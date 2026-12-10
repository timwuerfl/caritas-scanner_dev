"""Editable monitoring questions with an archive and version history."""
from alembic import op
import sqlalchemy as sa

revision = "0002_question_management"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 0001 creates the current ORM metadata when installing on a fresh database.
    columns = sa.inspect(op.get_bind()).get_columns("questions")
    if "archived_at" not in {column["name"] for column in columns}:
        op.add_column("questions", sa.Column("version", sa.Integer(), server_default="1", nullable=False))
        op.add_column("questions", sa.Column("revision", sa.Integer(), server_default="1", nullable=False))
        op.add_column("questions", sa.Column("archived_at", sa.DateTime(timezone=True)))
        op.add_column("questions", sa.Column("replaces_id", sa.String(8)))
        op.create_foreign_key("questions_replaces_id_fkey", "questions", "questions", ["replaces_id"], ["id"])
        op.create_unique_constraint("questions_replaces_id_key", "questions", ["replaces_id"])
    op.execute("CREATE SEQUENCE IF NOT EXISTS question_id_seq START 16 MAXVALUE 9999999")
    op.execute(
        "SELECT setval('question_id_seq', GREATEST(15, "
        "(SELECT max(substring(id FROM 2)::integer) FROM questions WHERE id ~ '^q[0-9]+$'), "
        "(SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END FROM question_id_seq)))"
    )


def downgrade() -> None:
    # Keep every question and its evidence if the application is rolled back.
    for column in ("replaces_id", "archived_at", "revision", "version"):
        op.drop_column("questions", column)
    op.execute("DROP SEQUENCE IF EXISTS question_id_seq")
