"""add optional English product and category fields

Revision ID: a7b9c2d4e6f1
Revises: 68c5c7365151
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "a7b9c2d4e6f1"
down_revision: Union[str, Sequence[str], None] = "68c5c7365151"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("categories") as batch_op:
        batch_op.add_column(sa.Column("name_en", sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column("description_en", sa.String(length=1000), nullable=True))

    with op.batch_alter_table("products") as batch_op:
        batch_op.add_column(sa.Column("name_en", sa.String(length=180), nullable=True))
        batch_op.add_column(sa.Column("description_en", sa.String(length=5000), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("products") as batch_op:
        batch_op.drop_column("description_en")
        batch_op.drop_column("name_en")

    with op.batch_alter_table("categories") as batch_op:
        batch_op.drop_column("description_en")
        batch_op.drop_column("name_en")
