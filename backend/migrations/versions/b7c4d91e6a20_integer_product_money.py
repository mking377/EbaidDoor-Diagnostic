"""store product prices as integer piastres and add currency

Revision ID: b7c4d91e6a20
Revises: 0a93ce4a2a57
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b7c4d91e6a20"
down_revision: Union[str, Sequence[str], None] = "0a93ce4a2a57"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("products") as batch_op:
        batch_op.alter_column(
            "price",
            existing_type=sa.Numeric(precision=12, scale=2),
            type_=sa.Integer(),
            existing_nullable=False,
        )
        batch_op.alter_column(
            "compare_at_price",
            existing_type=sa.Numeric(precision=12, scale=2),
            type_=sa.Integer(),
            existing_nullable=True,
        )
        batch_op.add_column(
            sa.Column(
                "currency",
                sa.String(length=3),
                server_default="EGP",
                nullable=False,
            )
        )
        batch_op.create_check_constraint(
            "ck_products_currency_code_length",
            "length(currency) = 3",
        )


def downgrade() -> None:
    with op.batch_alter_table("products") as batch_op:
        batch_op.drop_constraint(
            "ck_products_currency_code_length",
            type_="check",
        )
        batch_op.drop_column("currency")
        batch_op.alter_column(
            "price",
            existing_type=sa.Integer(),
            type_=sa.Numeric(precision=12, scale=2),
            existing_nullable=False,
        )
        batch_op.alter_column(
            "compare_at_price",
            existing_type=sa.Integer(),
            type_=sa.Numeric(precision=12, scale=2),
            existing_nullable=True,
        )
