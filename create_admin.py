"""
CleanCity — Secure Municipal Administrator Setup Utility
Creates or updates an administrator account in cleancity.db with a hashed password.
Never stores plain-text passwords.
"""

from contextlib import closing
from datetime import datetime
import getpass
import sys

from werkzeug.security import generate_password_hash

from app import get_db_connection, init_db


def main() -> int:
    print("=== CleanCity Municipal Administrator Setup ===")
    init_db()

    username = input("Enter administrator username (min 3 characters): ").strip()
    if len(username) < 3:
        print("Error: Username must be at least 3 characters.")
        return 1

    full_name = input("Enter administrator full name (default: Municipal Administrator): ").strip()
    if not full_name:
        full_name = "Municipal Administrator"

    password = getpass.getpass("Enter password (min 8 characters, input hidden): ")
    if len(password) < 8:
        print("Error: Password must be at least 8 characters.")
        return 1

    confirm_password = getpass.getpass("Confirm password: ")
    if password != confirm_password:
        print("Error: Passwords do not match.")
        return 1

    password_hash = generate_password_hash(password)
    created_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    with closing(get_db_connection()) as conn, conn:
        existing = conn.execute(
            "SELECT id FROM admins WHERE username = ?",
            (username,),
        ).fetchone()

        if existing:
            conn.execute(
                "UPDATE admins SET password_hash = ?, full_name = ? WHERE username = ?",
                (password_hash, full_name, username),
            )
            print(f"Updated administrator account '{username}' with a new secure password hash.")
        else:
            conn.execute(
                """
                INSERT INTO admins (username, password_hash, full_name, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (username, password_hash, full_name, created_at),
            )
            print(f"Created administrator account '{username}' securely in cleancity.db.")

    return 0


if __name__ == "__main__":
    sys.exit(main())
