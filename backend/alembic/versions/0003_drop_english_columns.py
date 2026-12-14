"""Drop the English columns: the scanner is German-only.

0001 builds the schema from the ORM metadata as it is when the migration runs, so a
database created after this change never had these columns while one created before it
does. Both directions therefore use IF EXISTS / IF NOT EXISTS.

The downgrade cannot bring the English text back. It re-adds every column as nullable;
the ones the previous release declared NOT NULL are filled with their German counterpart,
so that release's code, which expects text there, keeps running.
"""
from alembic import op

revision = "0003_drop_english_columns"
down_revision = "0002_question_management"
branch_labels = None
depends_on = None

# (table, column, type, German counterpart to fill from on downgrade — None for columns
# that were nullable before and stay empty)
_COLUMNS: tuple[tuple[str, str, str, str | None], ...] = (
    ("source_suggestions", "rationale_en", "TEXT", "rationale_de"),
    ("signals", "headline_en", "VARCHAR(600)", "headline_de"),
    ("signals", "summary_en", "TEXT", None),
    ("events", "name_en", "VARCHAR(400)", None),
    ("events", "note_en", "TEXT", None),
    ("digests", "lead_en", "TEXT", "lead_de"),
    ("digests", "friday_en", "TEXT", None),
    ("questions", "title_en", "TEXT", "title_de"),
    ("questions", "driver_en", "TEXT", "driver_de"),
    ("questions", "for_label_en", "VARCHAR(120)", "for_label_de"),
    ("questions", "for_en", "TEXT", "for_de"),
    ("questions", "against_label_en", "VARCHAR(120)", "against_label_de"),
    ("questions", "against_en", "TEXT", "against_de"),
    ("judgements", "rationale_en", "TEXT", "rationale_de"),
    ("edges", "evidence_en", "TEXT", None),
    ("forum_profiles", "treatment_en", "TEXT", "treatment_de"),
    ("network_gaps", "title_en", "TEXT", "title_de"),
    ("network_gaps", "detail_en", "TEXT", "detail_de"),
)


def upgrade() -> None:
    for table, column, _type, _german in _COLUMNS:
        op.execute(f"ALTER TABLE {table} DROP COLUMN IF EXISTS {column}")


def downgrade() -> None:
    for table, column, type_, german in _COLUMNS:
        op.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {type_}")
        if german is not None:
            op.execute(f"UPDATE {table} SET {column} = {german} WHERE {column} IS NULL")
