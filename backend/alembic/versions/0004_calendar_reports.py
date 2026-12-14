"""Store monthly and quarterly Lageberichte alongside the weekly archive."""
from alembic import op

revision = "0004_calendar_reports"
down_revision = "0003_drop_english_columns"
branch_labels = None
depends_on = None

_COLUMNS = {"period_kind": "VARCHAR(1)", "period_start": "DATE", "period_end": "DATE", "period_through": "DATE"}


def upgrade() -> None:
    # 0001 uses current ORM metadata on new installations.
    for column, kind in _COLUMNS.items():
        op.execute(f"ALTER TABLE digests ADD COLUMN IF NOT EXISTS {column} {kind}")


def downgrade() -> None:
    for column in _COLUMNS:
        op.drop_column("digests", column)
