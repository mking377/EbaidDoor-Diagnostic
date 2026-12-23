"""add immutable inventory movement ledger

Revision ID: d19f4a7c2e61
Revises: b7c4d91e6a20
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d19f4a7c2e61"
down_revision: Union[str, Sequence[str], None] = "b7c4d91e6a20"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "inventory_movements",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("product_id", sa.Integer(), nullable=False),
        sa.Column("movement_type", sa.String(length=12), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("previous_quantity", sa.Integer(), nullable=False),
        sa.Column("new_quantity", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=False),
        sa.Column("reference", sa.String(length=120), nullable=True),
        sa.Column("created_by", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "movement_type IN ('IN', 'OUT', 'ADJUSTMENT')",
            name="ck_inventory_movement_type",
        ),
        sa.CheckConstraint(
            "quantity != 0",
            name="ck_inventory_movement_quantity_nonzero",
        ),
        sa.CheckConstraint(
            "(movement_type IN ('IN', 'OUT') AND quantity > 0) "
            "OR (movement_type = 'ADJUSTMENT' AND quantity != 0)",
            name="ck_inventory_movement_quantity_direction",
        ),
        sa.CheckConstraint(
            "previous_quantity >= 0 AND new_quantity >= 0",
            name="ck_inventory_movement_balances_nonnegative",
        ),
        sa.CheckConstraint(
            "(movement_type = 'OUT' AND "
            "new_quantity = previous_quantity - quantity) "
            "OR (movement_type IN ('IN', 'ADJUSTMENT') AND "
            "new_quantity = previous_quantity + quantity)",
            name="ck_inventory_movement_balance_math",
        ),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_index(
        "ix_inventory_movements_product_created",
        "inventory_movements",
        ["product_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_inventory_movements_created_by",
        "inventory_movements",
        ["created_by"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_inventory_movements_created_by",
        table_name="inventory_movements",
    )
    op.drop_index(
        "ix_inventory_movements_product_created",
        table_name="inventory_movements",
    )
    op.drop_table("inventory_movements")
