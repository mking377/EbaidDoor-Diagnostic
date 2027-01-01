"use client";

type ProductPriceProps = {
  price: number;
  compareAtPrice?: number | null;
  formatMoney: (amount: number) => string;
  priceClassName?: string;
};

export function getDiscountPercent(
  price: number,
  compareAtPrice?: number | null,
): number | null {
  if (
    !Number.isFinite(price) ||
    !Number.isFinite(compareAtPrice) ||
    !compareAtPrice ||
    compareAtPrice <= price ||
    compareAtPrice <= 0 ||
    price < 0
  ) {
    return null;
  }

  return Math.round(((compareAtPrice - price) / compareAtPrice) * 100);
}

export default function ProductPrice({
  price,
  compareAtPrice,
  formatMoney,
  priceClassName = "text-base font-black text-[#874d39] dark:text-[#c4a16c]",
}: ProductPriceProps) {
  const discount = getDiscountPercent(price, compareAtPrice);

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={priceClassName}>{formatMoney(price)}</span>
      {discount !== null && (
        <>
          <span className="text-xs font-bold text-muted line-through">
            {formatMoney(compareAtPrice!)}
          </span>
          <span className="rounded-full bg-[#a64f35]/10 px-2 py-1 text-[10px] font-black text-[#a64f35] dark:text-[#e5a18a]">
            خصم {discount}%
          </span>
        </>
      )}
    </div>
  );
}
