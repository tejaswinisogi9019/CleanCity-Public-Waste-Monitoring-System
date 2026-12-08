"""
CleanCity — Public Waste Collection Monitoring System
Phase 3 & Phase 4: Python Flask Backend, SQLite Database (cleancity.db),
and Session-Protected Municipal Admin Dashboard APIs.
"""

from contextlib import closing
from datetime import datetime
from functools import wraps
import os
from pathlib import Path
import secrets
import sqlite3
import uuid

from flask import Flask, jsonify, make_response, redirect, request, send_from_directory, session
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "cleancity.db"
UPLOAD_DIR = BASE_DIR / "uploads"

MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB strict photo limit
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}

# Only serve safe public frontend assets; never expose cleancity.db, app.py, uploads/, admin.html, or admin.js
PUBLIC_FRONTEND_FILES = {
    "index.html",
    "report.html",
    "admin-login.html",
    "style.css",
    "script.js",
    "report.js",
}

ALLOWED_WASTE_CATEGORIES = {
    "Garbage pile",
    "Plastic waste",
    "Construction waste",
    "Food waste",
    "Other",
}

ALLOWED_WARDS = {
    "Ward 01 - Central Civic Zone",
    "Ward 02 - North Market Precinct",
    "Ward 03 - East Residential Sector",
    "Ward 04 - Green Park Colony",
    "Ward 05 - College & Campus Zone",
    "Ward 06 - South Transit Hub",
    "Ward 07 - West Industrial Estate",
    "Ward 08 - Riverfront Precinct",
}

ALLOWED_COMPLAINT_STATUSES = {"Pending", "In Progress", "Resolved"}

app = Flask(__name__)
# Read signing secret from environment or generate a strong random runtime key
app.secret_key = os.environ.get("CLEANCITY_SECRET_KEY") or secrets.token_hex(32)
app.config.update(
    MAX_CONTENT_LENGTH=MAX_IMAGE_SIZE_BYTES + 128 * 1024,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_NAME="cleancity_admin_session",
)


def get_db_connection() -> sqlite3.Connection:
    """Open a SQLite connection to cleancity.db with row access by column name."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def provision_env_admin(conn: sqlite3.Connection) -> None:
    """
    Create an initial administrator from environment variables if configured.
    Never stores or hardcodes plain-text passwords in source code.
    """
    env_username = (os.environ.get("CLEANCITY_ADMIN_USERNAME") or "").strip()
    env_password = os.environ.get("CLEANCITY_ADMIN_PASSWORD") or ""
    env_full_name = (os.environ.get("CLEANCITY_ADMIN_NAME") or "Municipal Administrator").strip()

    if not env_username or not env_password:
        return

    existing = conn.execute(
        "SELECT id FROM admins WHERE username = ?",
        (env_username,),
    ).fetchone()

    if existing is None:
        conn.execute(
            """
            INSERT INTO admins (username, password_hash, full_name, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (
                env_username,
                generate_password_hash(env_password),
                env_full_name or "Municipal Administrator",
                datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            ),
        )


def init_db() -> None:
    """Create the uploads directory, reports table, admins table, and optional env-configured admin."""
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    with closing(get_db_connection()) as conn, conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                complaint_id TEXT UNIQUE NOT NULL,
                citizen_name TEXT NOT NULL,
                waste_category TEXT NOT NULL,
                ward TEXT NOT NULL,
                area_locality TEXT NOT NULL,
                complete_address TEXT NOT NULL,
                problem_description TEXT NOT NULL,
                photo_filename TEXT NOT NULL,
                latitude REAL,
                longitude REAL,
                submitted_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Pending'
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS admins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        provision_env_admin(conn)


def get_authenticated_admin():
    """Verify the current Flask session maps to a real admin row in SQLite."""
    admin_id = session.get("admin_id")
    if not admin_id:
        return None
    with closing(get_db_connection()) as conn:
        admin_row = conn.execute(
            "SELECT id, username, full_name FROM admins WHERE id = ?",
            (admin_id,),
        ).fetchone()
    if admin_row is None:
        session.clear()
        return None
    return admin_row


def admin_page_required(view_func):
    """Redirect unauthenticated visitors away from protected admin HTML/JS resources."""
    @wraps(view_func)
    def wrapped(*args, **kwargs):
        if get_authenticated_admin() is None:
            return redirect("/admin-login.html")
        response = make_response(view_func(*args, **kwargs))
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        return response
    return wrapped


def admin_api_required(view_func):
    """Return 401 Unauthorized JSON for unauthenticated admin API requests."""
    @wraps(view_func)
    def wrapped(*args, **kwargs):
        admin = get_authenticated_admin()
        if admin is None:
            return jsonify({"error": "Administrator authentication required."}), 401
        response = make_response(view_func(admin, *args, **kwargs))
        response.headers["Cache-Control"] = "no-store"
        return response
    return wrapped


def is_valid_image_bytes(data: bytes, ext: str) -> bool:
    """Verify file magic bytes match an allowed image format (JPEG, PNG, or WebP)."""
    if ext in {".jpg", ".jpeg"}:
        return data.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return False


def parse_optional_coordinate(raw_value: str | None, min_val: float, max_val: float, label: str) -> tuple[float | None, str | None]:
    """Parse an optional GPS coordinate string and validate its numeric range."""
    if raw_value is None or raw_value.strip() == "":
        return None, None
    try:
        value = float(raw_value.strip())
    except ValueError:
        return None, f"{label} must be a valid number."
    if not (min_val <= value <= max_val):
        return None, f"{label} must be between {min_val} and {max_val}."
    return round(value, 6), None


def serialize_report_row(row: sqlite3.Row) -> dict:
    """Convert a SQLite report row into a safe JSON dict for authenticated municipal admins."""
    return {
        "complaint_id": row["complaint_id"],
        "citizen_name": row["citizen_name"],
        "waste_category": row["waste_category"],
        "ward": row["ward"],
        "area_locality": row["area_locality"],
        "complete_address": row["complete_address"],
        "problem_description": row["problem_description"],
        "latitude": row["latitude"],
        "longitude": row["longitude"],
        "submitted_at": row["submitted_at"],
        "status": row["status"],
        "photo_url": f"/api/admin/reports/{row['complaint_id']}/photo",
    }


def query_complaint_stats(conn: sqlite3.Connection) -> dict[str, int]:
    """Return total, pending, in_progress, and resolved complaint counts."""
    row = conn.execute(
        """
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END), 0) AS pending,
            COALESCE(SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END), 0) AS in_progress,
            COALESCE(SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END), 0) AS resolved
        FROM reports
        """
    ).fetchone()
    return {
        "total": int(row["total"]),
        "pending": int(row["pending"]),
        "in_progress": int(row["in_progress"]),
        "resolved": int(row["resolved"]),
    }


@app.errorhandler(413)
@app.errorhandler(RequestEntityTooLarge)
def handle_file_too_large(_error):
    """Return a clean JSON error when an uploaded payload exceeds the 5 MB limit."""
    return (
        jsonify(
            {
                "error": "Uploaded photograph exceeds the 5 MB size limit. Please choose a smaller image."
            }
        ),
        413,
    )


# ---------------------------------------------------------------------------
# Public Frontend Routes (Citizen Portal)
# ---------------------------------------------------------------------------

@app.get("/")
def serve_home():
    """Serve the Phase 1 homepage."""
    return send_from_directory(BASE_DIR, "index.html")


@app.get("/admin-login.html")
def serve_admin_login():
    """Serve the Municipal Admin Login page, or redirect straight to dashboard if already logged in."""
    init_db()
    if get_authenticated_admin() is not None:
        return redirect("/admin.html")
    return send_from_directory(BASE_DIR, "admin-login.html")


@app.get("/admin")
@app.get("/admin.html")
@admin_page_required
def serve_admin_dashboard():
    """Serve the protected Municipal Admin Dashboard only to authenticated administrators."""
    return send_from_directory(BASE_DIR, "admin.html")


@app.get("/admin.js")
@admin_api_required
def serve_admin_script(_admin):
    """Serve dashboard JavaScript only to authenticated administrators."""
    return send_from_directory(BASE_DIR, "admin.js")


@app.get("/<path:filename>")
def serve_frontend_asset(filename: str):
    """Serve only whitelisted public frontend files to keep database, uploads, and admin files private."""
    if filename not in PUBLIC_FRONTEND_FILES:
        return jsonify({"error": "Resource not found."}), 404
    return send_from_directory(BASE_DIR, filename)


# ---------------------------------------------------------------------------
# Citizen Report Submission API (Write-Only, No Public Data Exposure)
# ---------------------------------------------------------------------------

@app.post("/api/reports")
def create_report():
    """Validate, store photo safely in uploads/, and save a waste report in cleancity.db."""
    init_db()

    citizen_name = (request.form.get("citizenName") or "").strip()
    waste_category = (request.form.get("wasteCategory") or "").strip()
    ward = (request.form.get("wardSelect") or "").strip()
    area_locality = (request.form.get("areaLocality") or "").strip()
    complete_address = (request.form.get("garbageAddress") or "").strip()
    problem_description = (request.form.get("problemDescription") or "").strip()

    field_errors: dict[str, str] = {}

    if len(citizen_name) < 2 or len(citizen_name) > 80:
        field_errors["citizenName"] = "Citizen name must be between 2 and 80 characters."

    if waste_category not in ALLOWED_WASTE_CATEGORIES:
        field_errors["wasteCategory"] = "Please select a valid waste category."

    if ward not in ALLOWED_WARDS:
        field_errors["wardSelect"] = "Please select a valid municipal ward."

    if len(area_locality) < 2 or len(area_locality) > 100:
        field_errors["areaLocality"] = "Area or locality must be between 2 and 100 characters."

    if len(complete_address) < 8 or len(complete_address) > 250:
        field_errors["garbageAddress"] = "Complete garbage address must be between 8 and 250 characters."

    if len(problem_description) < 10 or len(problem_description) > 500:
        field_errors["problemDescription"] = "Problem description must be between 10 and 500 characters."

    # Validate optional GPS coordinates
    lat_raw = request.form.get("latitude")
    lng_raw = request.form.get("longitude")
    latitude, lat_err = parse_optional_coordinate(lat_raw, -90.0, 90.0, "Latitude")
    longitude, lng_err = parse_optional_coordinate(lng_raw, -180.0, 180.0, "Longitude")

    if lat_err:
        field_errors["latitude"] = lat_err
    if lng_err:
        field_errors["longitude"] = lng_err
    if (latitude is None) != (longitude is None) and not lat_err and not lng_err:
        field_errors["gps"] = "Both latitude and longitude must be provided together when GPS is attached."

    # Validate uploaded photograph
    photo_file = request.files.get("garbagePhoto")
    if not photo_file or not photo_file.filename:
        field_errors["garbagePhoto"] = "Please upload a garbage photograph (JPG, PNG, or WebP)."
        return jsonify({"error": "Please fix the validation errors below.", "fields": field_errors}), 400

    original_safe_name = secure_filename(photo_file.filename)
    file_ext = Path(original_safe_name).suffix.lower()
    if file_ext not in ALLOWED_EXTENSIONS:
        field_errors["garbagePhoto"] = "Unsupported image format. Only JPG, PNG, and WebP files are allowed."
        return jsonify({"error": "Please fix the validation errors below.", "fields": field_errors}), 400

    file_bytes = photo_file.read()
    if len(file_bytes) == 0:
        field_errors["garbagePhoto"] = "The uploaded image file is empty."
        return jsonify({"error": "Please fix the validation errors below.", "fields": field_errors}), 400

    if len(file_bytes) > MAX_IMAGE_SIZE_BYTES:
        field_errors["garbagePhoto"] = "Image exceeds the 5 MB size limit."
        return (
            jsonify({"error": "Uploaded photograph exceeds the 5 MB size limit.", "fields": field_errors}),
            413,
        )

    if not is_valid_image_bytes(file_bytes[:16], file_ext):
        field_errors["garbagePhoto"] = "Invalid image content. Please upload a genuine JPG, PNG, or WebP photo."
        return jsonify({"error": "Please fix the validation errors below.", "fields": field_errors}), 400

    if field_errors:
        return jsonify({"error": "Please fix the validation errors below.", "fields": field_errors}), 400

    # Generate unique collision-free filename in uploads/
    now = datetime.now()
    timestamp_prefix = now.strftime("%Y%m%d_%H%M%S")
    unique_suffix = uuid.uuid4().hex[:8]
    stem = Path(original_safe_name).stem or "waste_photo"
    stored_filename = f"{timestamp_prefix}_{unique_suffix}_{stem}{file_ext}"
    destination_path = UPLOAD_DIR / stored_filename

    try:
        destination_path.write_bytes(file_bytes)
    except OSError:
        return jsonify({"error": "Failed to store the uploaded photograph on the server."}), 500

    submitted_at = now.strftime("%Y-%m-%d %H:%M:%S")
    temp_complaint_id = f"TEMP-{uuid.uuid4().hex}"
    default_status = "Pending"

    try:
        with closing(get_db_connection()) as conn, conn:
            cursor = conn.execute(
                """
                INSERT INTO reports (
                    complaint_id,
                    citizen_name,
                    waste_category,
                    ward,
                    area_locality,
                    complete_address,
                    problem_description,
                    photo_filename,
                    latitude,
                    longitude,
                    submitted_at,
                    status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    temp_complaint_id,
                    citizen_name,
                    waste_category,
                    ward,
                    area_locality,
                    complete_address,
                    problem_description,
                    stored_filename,
                    latitude,
                    longitude,
                    submitted_at,
                    default_status,
                ),
            )
            row_id = cursor.lastrowid
            complaint_id = f"CC-{now.year}-{row_id:04d}"
            conn.execute(
                "UPDATE reports SET complaint_id = ? WHERE id = ?",
                (complaint_id, row_id),
            )
    except sqlite3.Error:
        destination_path.unlink(missing_ok=True)
        return jsonify({"error": "Could not save the report to the database. Please try again."}), 500

    return (
        jsonify(
            {
                "message": "Your garbage report has been saved successfully.",
                "complaint_id": complaint_id,
                "status": default_status,
                "submitted_at": submitted_at,
            }
        ),
        201,
    )


# ---------------------------------------------------------------------------
# Municipal Admin Authentication & Protected Dashboard APIs
# ---------------------------------------------------------------------------

@app.post("/api/admin/login")
def admin_login():
    """Authenticate an administrator using hashed credentials and start a Flask session."""
    init_db()
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""

    if not username or not password:
        return jsonify({"error": "Username and password are required."}), 400

    with closing(get_db_connection()) as conn:
        admin_count = conn.execute("SELECT COUNT(*) FROM admins").fetchone()[0]
        if admin_count == 0:
            return (
                jsonify(
                    {
                        "error": (
                            "No administrator account has been configured yet. "
                            "Run `python create_admin.py` or set CLEANCITY_ADMIN_USERNAME and CLEANCITY_ADMIN_PASSWORD."
                        )
                    }
                ),
                503,
            )

        admin_row = conn.execute(
            "SELECT id, username, password_hash, full_name FROM admins WHERE username = ?",
            (username,),
        ).fetchone()

    if admin_row is None or not check_password_hash(admin_row["password_hash"], password):
        return jsonify({"error": "Invalid administrator username or password."}), 401

    session.clear()
    session["admin_id"] = admin_row["id"]
    session["admin_username"] = admin_row["username"]
    session["admin_full_name"] = admin_row["full_name"]

    return (
        jsonify(
            {
                "message": "Login successful.",
                "admin": {
                    "username": admin_row["username"],
                    "full_name": admin_row["full_name"],
                },
                "redirect": "/admin.html",
            }
        ),
        200,
    )


@app.post("/api/admin/logout")
def admin_logout():
    """Terminate the current administrator session."""
    session.clear()
    response = make_response(jsonify({"message": "Logged out successfully."}), 200)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/admin/session")
@admin_api_required
def admin_session_info(admin):
    """Return the authenticated administrator's profile info."""
    return jsonify(
        {
            "authenticated": True,
            "admin": {
                "username": admin["username"],
                "full_name": admin["full_name"],
            },
        }
    )


@app.get("/api/admin/stats")
@admin_api_required
def admin_stats(_admin):
    """Return total, pending, in-progress, and resolved complaint counts."""
    init_db()
    with closing(get_db_connection()) as conn:
        stats = query_complaint_stats(conn)
    return jsonify({"stats": stats})


@app.get("/api/admin/reports")
@admin_api_required
def admin_list_reports(_admin):
    """List citizen complaints with optional search by Complaint ID and ward/category/status filters."""
    init_db()
    search_id = (request.args.get("search") or "").strip()
    ward_filter = (request.args.get("ward") or "").strip()
    category_filter = (request.args.get("waste_category") or "").strip()
    status_filter = (request.args.get("status") or "").strip()

    clauses: list[str] = []
    params: list[str] = []

    if search_id:
        clauses.append("UPPER(complaint_id) LIKE UPPER(?)")
        params.append(f"%{search_id}%")
    if ward_filter:
        clauses.append("ward = ?")
        params.append(ward_filter)
    if category_filter:
        clauses.append("waste_category = ?")
        params.append(category_filter)
    if status_filter:
        if status_filter not in ALLOWED_COMPLAINT_STATUSES:
            return jsonify({"error": "Invalid status filter value."}), 400
        clauses.append("status = ?")
        params.append(status_filter)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    query = f"SELECT * FROM reports {where_sql} ORDER BY id DESC"

    with closing(get_db_connection()) as conn:
        rows = conn.execute(query, params).fetchall()
        stats = query_complaint_stats(conn)

    return jsonify(
        {
            "reports": [serialize_report_row(row) for row in rows],
            "stats": stats,
        }
    )


@app.get("/api/admin/reports/<complaint_id>")
@admin_api_required
def admin_get_report(_admin, complaint_id: str):
    """Fetch full details for a single complaint by its Complaint ID."""
    init_db()
    with closing(get_db_connection()) as conn:
        row = conn.execute(
            "SELECT * FROM reports WHERE complaint_id = ?",
            (complaint_id.strip(),),
        ).fetchone()

    if row is None:
        return jsonify({"error": "Complaint not found."}), 404

    return jsonify({"report": serialize_report_row(row)})


@app.get("/api/admin/reports/<complaint_id>/photo")
@admin_api_required
def admin_get_report_photo(_admin, complaint_id: str):
    """Serve an uploaded complaint photograph exclusively to authenticated administrators."""
    init_db()
    with closing(get_db_connection()) as conn:
        row = conn.execute(
            "SELECT photo_filename FROM reports WHERE complaint_id = ?",
            (complaint_id.strip(),),
        ).fetchone()

    if row is None:
        return jsonify({"error": "Complaint not found."}), 404

    photo_filename = row["photo_filename"]
    upload_root = UPLOAD_DIR.resolve()
    photo_path = (upload_root / photo_filename).resolve()

    if photo_path.parent != upload_root or not photo_path.is_file():
        return jsonify({"error": "Photograph file not found."}), 404

    return send_from_directory(UPLOAD_DIR, photo_filename)


@app.patch("/api/admin/reports/<complaint_id>/status")
@admin_api_required
def admin_update_report_status(_admin, complaint_id: str):
    """Update a complaint's workflow status (Pending, In Progress, or Resolved)."""
    init_db()
    data = request.get_json(silent=True) or {}
    new_status = (data.get("status") or "").strip()

    if new_status not in ALLOWED_COMPLAINT_STATUSES:
        return (
            jsonify(
                {
                    "error": "Invalid status. Allowed values are Pending, In Progress, and Resolved."
                }
            ),
            400,
        )

    clean_id = complaint_id.strip()
    with closing(get_db_connection()) as conn, conn:
        existing = conn.execute(
            "SELECT id FROM reports WHERE complaint_id = ?",
            (clean_id,),
        ).fetchone()
        if existing is None:
            return jsonify({"error": "Complaint not found."}), 404

        conn.execute(
            "UPDATE reports SET status = ? WHERE complaint_id = ?",
            (new_status, clean_id),
        )
        updated_row = conn.execute(
            "SELECT * FROM reports WHERE complaint_id = ?",
            (clean_id,),
        ).fetchone()
        stats = query_complaint_stats(conn)

    return jsonify(
        {
            "message": f"Complaint {clean_id} updated to {new_status}.",
            "report": serialize_report_row(updated_row),
            "stats": stats,
        }
    )


if __name__ == "__main__":
    init_db()
    app.run(host="127.0.0.1", port=5000, debug=False)
