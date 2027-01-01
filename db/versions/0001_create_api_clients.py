"""create api_clients

Revision ID: 0001
Revises:
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "api_clients",
        sa.Column("id", postgresql.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("key_hash", sa.CHAR(64), nullable=False),
        sa.Column("max_concurrent_calls", sa.Integer(), nullable=False),
        sa.Column("max_calls_per_second", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id", name="api_clients_pkey"),
        sa.UniqueConstraint("key_hash", name="api_clients_key_hash_key"),
        sa.CheckConstraint('"max_concurrent_calls" > 0', name="api_clients_concurrency_check"),
        sa.CheckConstraint('"max_calls_per_second" > 0', name="api_clients_cps_check"),
    )


def downgrade() -> None:
    op.drop_table("api_clients")
