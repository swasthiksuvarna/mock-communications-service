"""Alembic environment. The connection string comes from the environment, never from a file in git."""

import os
from pathlib import Path

from alembic import context
from sqlalchemy import create_engine, make_url, pool, text

# Serialises concurrent deployers; released when the transaction ends.
LOCK_ID = 727_001


def database_url() -> str:
    secret_file = os.environ.get("DATABASE_URL_FILE")
    return Path(secret_file).read_text().strip() if secret_file else os.environ["DATABASE_URL"]


def run_migrations() -> None:
    url = make_url(database_url()).set(drivername="postgresql+psycopg")
    ssl = os.environ.get("DATABASE_SSL", "false").lower() == "true"
    engine = create_engine(url, poolclass=pool.NullPool, connect_args={"sslmode": "verify-full"} if ssl else {})

    with engine.connect() as connection:
        context.configure(connection=connection)
        with context.begin_transaction():
            connection.execute(text("SELECT pg_advisory_xact_lock(:id)"), {"id": LOCK_ID})
            context.run_migrations()


run_migrations()
