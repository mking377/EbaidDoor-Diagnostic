"""Add optional database-backed product image payloads."""

from alembic import op
import sqlalchemy as sa

revision = "b3e7c9a1d5f2"
down_revision = "a7b9c2d4e6f1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "product_images",
        sa.Column("image_data", sa.LargeBinary(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("product_images", "image_data")
