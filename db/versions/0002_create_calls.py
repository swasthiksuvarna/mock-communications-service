"""create calls

Revision ID: 0002
Revises: 0001
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "calls",
        sa.Column("id", postgresql.UUID(), nullable=False),
        sa.Column("api_client_id", postgresql.UUID(), nullable=False),
        sa.Column("from_number", sa.String(16), nullable=False),
        sa.Column("to_number", sa.String(16), nullable=False),
        sa.Column("metadata", postgresql.JSONB(), server_default=sa.text("'{}'"), nullable=False),
        sa.Column("outcome", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("recording_key", sa.String(255), nullable=True),
        sa.Column("created_at", sa.TIMESTAMP(timezone=True), nullable=False),
        sa.Column("updated_at", sa.TIMESTAMP(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="calls_pkey"),
        sa.ForeignKeyConstraint(["api_client_id"], ["api_clients.id"], name="calls_api_client_fk"),
        sa.CheckConstraint("\"outcome\" IN ('ANSWERED', 'UNANSWERED')", name="calls_outcome_check"),
        sa.CheckConstraint(
            "\"status\" IN ('QUEUED', 'RINGING', 'ANSWERED', 'UNANSWERED', 'COMPLETED')",
            name="calls_status_check",
        ),
    )
    # Backs the foreign key and per-client history in time order.
    op.create_index("calls_api_client_created_idx", "calls", ["api_client_id", "created_at"])


def downgrade() -> None:
    op.drop_table("calls")
