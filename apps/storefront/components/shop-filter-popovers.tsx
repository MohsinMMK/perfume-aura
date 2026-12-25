"use client";

import {
  ArrowDown01Icon,
  GridViewIcon,
  RulerIcon,
  Sorting01Icon,
  Tag01Icon,
  Tick02Icon,
  UserGroupIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { cn } from "@perfume-aura/ui/lib/utils";
import {
  shopListingHref,
  shopListingSizesForSegment,
  withShopListingBrand,
  withShopListingSegment,
  withShopListingSize,
  withShopListingSort,
  withShopListingWearer,
  type ShopListingQuery,
  type ShopListingBrandOption,
  type ShopListingSegment,
  type ShopListingSize,
  type ShopListingSort,
  type ShopListingWearer,
} from "@/lib/shop-listing-query";

type FilterMenu = "collection" | "wearer" | "brand" | "size" | "sort";

const collectionOptions = [
  { value: "all", label: "All" },
  { value: "signature", label: "Signature" },
  { value: "inspired", label: "Inspired" },
  { value: "unknown", label: "Unknown" },
] as const satisfies readonly Readonly<{
  value: ShopListingSegment;
  label: string;
}>[];

const wearerOptions = [
  { value: "all", label: "All wearers" },
  { value: "men", label: "Men" },
  { value: "women", label: "Women" },
  { value: "unisex", label: "Unisex" },
] as const satisfies readonly Readonly<{
  value: ShopListingWearer;
  label: string;
}>[];

const sortOptions = [
  { value: "catalog", label: "Default" },
  { value: "name-asc", label: "A–Z" },
  { value: "name-desc", label: "Z–A" },
] as const satisfies readonly Readonly<{
  value: ShopListingSort;
  label: string;
}>[];

const triggerClassName =
  "shop-chip min-h-12 rounded-[var(--aura-radius)] px-3 font-display text-base leading-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[var(--aura-ivory)]";
const menuScrollDismissDistancePx = 20;

const idleTriggerClassName =
  "border-[color:var(--aura-rule)] bg-transparent text-[var(--aura-ivory)] hover:border-[var(--aura-ivory)] hover:bg-transparent hover:text-[var(--aura-ivory)]";

function optionClassName(selected: boolean): string {
  return cn(
    "flex min-h-11 items-center justify-between gap-4 rounded-[var(--aura-radius)] px-3 font-display text-lg uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)]",
    selected
      ? "bg-[var(--aura-ink)] text-[var(--aura-ivory)]"
      : "text-[var(--aura-ink)] hover:bg-[color:rgb(16_11_6_/_9%)]",
  );
}

function ActiveTick({ visible }: Readonly<{ visible: boolean }>) {
  return visible ? (
    <HugeiconsIcon
      icon={Tick02Icon}
      strokeWidth={2}
      className="size-4"
      aria-hidden="true"
    />
  ) : null;
}

function FilterChevron({ open }: Readonly<{ open: boolean }>) {
  return (
    <HugeiconsIcon
      icon={ArrowDown01Icon}
      strokeWidth={2}
      data-filter-chevron
      className={cn(
        "size-2.5 shrink-0 opacity-70 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none max-[359px]:size-2",
        open && "rotate-180",
      )}
      aria-hidden="true"
    />
  );
}

// One option row: closed menus keep their links out of the tab order.
function FilterOption({
  href,
  selected,
  open,
  onSelect,
  current = "true",
  count,
  children,
}: Readonly<{
  href: string;
  selected: boolean;
  open: boolean;
  onSelect: () => void;
  current?: "page" | "true";
  count?: number;
  children: ReactNode;
}>) {
  const tick = <ActiveTick visible={selected} />;
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={selected ? current : undefined}
      tabIndex={open ? undefined : -1}
      onClick={onSelect}
      className={optionClassName(selected)}
    >
      {children}
      {count == null ? (
        tick
      ) : (
        <span className="flex shrink-0 items-center gap-2">
          <span className="font-sans text-xs font-medium normal-case opacity-65">
            {count}
          </span>
          {tick}
        </span>
      )}
    </Link>
  );
}

// Closed panels stay laid out while invisible, so their option links opt out of
// viewport prefetch instead of requesting every filter combination on load.
function FilterPanel({
  id,
  label,
  open,
  className,
  children,
}: Readonly<{
  id: string;
  label: string;
  open: boolean;
  className: string;
  children: ReactNode;
}>) {
  return (
    <div
      id={id}
      role="group"
      aria-label={label}
      aria-hidden={!open}
      className={cn(
        "absolute left-0 top-[calc(100%+0.5rem)] z-30 flex origin-top-left flex-col gap-1 rounded-[var(--aura-radius)] bg-[var(--aura-ivory)] p-2 text-[var(--aura-ink)] shadow-[0_4px_8px_rgb(0_0_0_/_28%)] ring-1 ring-[color:rgb(16_11_6_/_18%)] transition-[opacity,transform,visibility] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
        open
          ? "visible scale-100 opacity-100"
          : "pointer-events-none invisible scale-95 opacity-0",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function ShopFilterPopovers({
  query,
  sizeCounts,
  brandOptions,
  wearerCounts,
  compact = false,
}: Readonly<{
  query: ShopListingQuery;
  sizeCounts: Readonly<Record<ShopListingSize, number>>;
  brandOptions: readonly ShopListingBrandOption[];
  wearerCounts: Readonly<Record<ShopListingWearer, number>>;
  compact?: boolean;
}>) {
  const [openMenu, setOpenMenu] = useState<FilterMenu | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const activeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuBaseId = useId();
  const collectionMenuId = `${menuBaseId}-collection`;
  const wearerMenuId = `${menuBaseId}-wearer`;
  const brandMenuId = `${menuBaseId}-brand`;
  const sizeMenuId = `${menuBaseId}-size`;
  const sortMenuId = `${menuBaseId}-sort`;
  const selectedCollection =
    collectionOptions.find((option) => option.value === query.collection) ??
    collectionOptions[0];
  const selectedWearer =
    wearerOptions.find((option) => option.value === query.wearer) ??
    wearerOptions[0];
  const wearerLabel = query.wearer === "all" ? "Wearer" : selectedWearer.label;
  const selectedBrand = brandOptions.find(
    (option) => option.value === query.brand,
  );
  const brandLabel = compact ? "Brand" : selectedBrand?.label ?? "Brands";
  const hasSelectedSize = query.sizes.length > 0;
  const selectedSize = query.sizes.length === 1 ? query.sizes[0] : undefined;
  const sizeLabel =
    selectedSize != null
      ? `${selectedSize} ml`
      : query.sizes.length > 1
        ? `${query.sizes.length} sizes`
        : "Sizes";
  const selectedSort =
    sortOptions.find((option) => option.value === query.sort) ?? sortOptions[0];
  const sortLabel = query.sort === "catalog" ? "Sort" : selectedSort.label;
  const visibleSizes = shopListingSizesForSegment(query.collection);
  // On phones the menus anchor to the whole filter row rather than to each
  // narrow trigger, so every panel stays on screen whichever slot it opens from.
  const menuWrapClassName = cn(compact ? "static" : "relative", compact && "min-w-0");
  // A trigger turns cream while its filter is set. The phone row hides each
  // trigger's icon, so its start padding goes too.
  const triggerClass = (active: boolean): string =>
    cn(
      triggerClassName,
      active ? "aura-cream-action" : idleTriggerClassName,
      compact && "min-h-11 w-full gap-0.5 px-1 text-[0.68rem] has-data-[icon=inline-start]:pl-1 max-[359px]:px-0.5 max-[359px]:text-[0.625rem] max-[359px]:has-data-[icon=inline-start]:pl-0.5 [&_[data-icon=inline-start]]:hidden",
    );

  useEffect(() => {
    if (openMenu == null) return;
    const openingScrollY = window.scrollY;

    function handlePointerDown(event: PointerEvent): void {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) {
        return;
      }
      setOpenMenu(null);
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpenMenu(null);
      activeTriggerRef.current?.focus();
    }

    function handleScroll(): void {
      if (
        Math.abs(window.scrollY - openingScrollY) <
        menuScrollDismissDistancePx
      ) {
        return;
      }
      const activeElement = document.activeElement;
      const restoreTriggerFocus =
        activeElement instanceof Node &&
        activeElement !== activeTriggerRef.current &&
        Boolean(rootRef.current?.contains(activeElement));
      setOpenMenu(null);
      if (restoreTriggerFocus) {
        window.requestAnimationFrame(() =>
          activeTriggerRef.current?.focus({ preventScroll: true }),
        );
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll);
    };
  }, [openMenu]);

  function toggleMenu(
    menu: FilterMenu,
    event: MouseEvent<HTMLButtonElement>,
  ): void {
    activeTriggerRef.current = event.currentTarget;
    setOpenMenu((current) => (current === menu ? null : menu));
  }

  function closeMenus(): void {
    setOpenMenu(null);
    // The chosen option is hidden with its menu, so focus goes back to the button.
    activeTriggerRef.current?.focus({ preventScroll: true });
  }

  return (
    <div
      ref={rootRef}
      role="group"
      className={cn(
        "flex flex-wrap items-center gap-2",
        compact && "contents",
      )}
      aria-label="Shop filters"
    >
      <div className={menuWrapClassName}>
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-label={`Collection, ${selectedCollection.label}`}
          aria-expanded={openMenu === "collection"}
          aria-controls={collectionMenuId}
          onClick={(event) => toggleMenu("collection", event)}
          className={triggerClass(true)}
        >
          <HugeiconsIcon icon={GridViewIcon} strokeWidth={1.8} data-icon="inline-start" />
          <span className={cn(compact && "truncate")}>
            {selectedCollection.label}
          </span>
          <FilterChevron open={openMenu === "collection"} />
        </Button>
        <FilterPanel
          id={collectionMenuId}
          label="Choose a collection"
          open={openMenu === "collection"}
          className="w-44"
        >
          {collectionOptions.map((option) => (
            <FilterOption
              key={option.value}
              href={shopListingHref(withShopListingSegment(query, option.value))}
              selected={query.collection === option.value}
              current="page"
              open={openMenu === "collection"}
              onSelect={closeMenus}
            >
              {option.label}
            </FilterOption>
          ))}
        </FilterPanel>
      </div>

      <div className={menuWrapClassName}>
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-label={
            query.wearer === "all" ? "Choose who it is for" : `Wearer, ${selectedWearer.label}`
          }
          aria-expanded={openMenu === "wearer"}
          aria-controls={wearerMenuId}
          onClick={(event) => toggleMenu("wearer", event)}
          className={triggerClass(query.wearer !== "all")}
        >
          <HugeiconsIcon icon={UserGroupIcon} strokeWidth={1.8} data-icon="inline-start" />
          <span className={cn(compact && "truncate")}>{wearerLabel}</span>
          <FilterChevron open={openMenu === "wearer"} />
        </Button>
        <FilterPanel
          id={wearerMenuId}
          label="Choose who it is for"
          open={openMenu === "wearer"}
          className="w-52"
        >
          {wearerOptions.map((option) => (
            <FilterOption
              key={option.value}
              href={shopListingHref(withShopListingWearer(query, option.value))}
              selected={query.wearer === option.value}
              count={wearerCounts[option.value]}
              open={openMenu === "wearer"}
              onSelect={closeMenus}
            >
              {option.label}
            </FilterOption>
          ))}
        </FilterPanel>
      </div>

      <div className={menuWrapClassName}>
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-label={
            selectedBrand ? `Brand, ${selectedBrand.label}` : "Choose a brand"
          }
          aria-expanded={openMenu === "brand"}
          aria-controls={brandMenuId}
          onClick={(event) => toggleMenu("brand", event)}
          className={triggerClass(Boolean(query.brand))}
        >
          <HugeiconsIcon icon={Tag01Icon} strokeWidth={1.8} data-icon="inline-start" />
          <span className="truncate">{brandLabel}</span>
          <FilterChevron open={openMenu === "brand"} />
        </Button>
        <FilterPanel
          id={brandMenuId}
          label={`Choose a brand from ${brandOptions.length} available brands`}
          open={openMenu === "brand"}
          className="max-h-[min(28rem,62vh)] w-[min(18rem,calc(100vw-2*var(--aura-gutter)))] overflow-y-auto overscroll-contain"
        >
          <FilterOption
            href={shopListingHref(withShopListingBrand(query))}
            selected={!query.brand}
            open={openMenu === "brand"}
            onSelect={closeMenus}
          >
            All brands
          </FilterOption>
          {brandOptions.map((option) => (
            <FilterOption
              key={option.value}
              href={shopListingHref(withShopListingBrand(query, option.value))}
              selected={query.brand === option.value}
              count={option.count}
              open={openMenu === "brand"}
              onSelect={closeMenus}
            >
              <span className="truncate">{option.label}</span>
            </FilterOption>
          ))}
        </FilterPanel>
      </div>

      <div className={menuWrapClassName}>
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-label={query.sizes.length > 0 ? `Size, ${sizeLabel}` : "Choose a size"}
          aria-expanded={openMenu === "size"}
          aria-controls={sizeMenuId}
          onClick={(event) => toggleMenu("size", event)}
          className={triggerClass(hasSelectedSize)}
        >
          <HugeiconsIcon icon={RulerIcon} strokeWidth={1.8} data-icon="inline-start" />
          <span className={cn(compact && "truncate")}>{sizeLabel}</span>
          <FilterChevron open={openMenu === "size"} />
        </Button>
        <FilterPanel
          id={sizeMenuId}
          label="Choose a size"
          open={openMenu === "size"}
          className="w-48"
        >
          <FilterOption
            href={shopListingHref(withShopListingSize(query))}
            selected={!hasSelectedSize}
            open={openMenu === "size"}
            onSelect={closeMenus}
          >
            All sizes
          </FilterOption>
          {visibleSizes.map((size) => (
            <FilterOption
              key={size}
              href={shopListingHref(withShopListingSize(query, size))}
              selected={selectedSize === size}
              count={sizeCounts[size]}
              open={openMenu === "size"}
              onSelect={closeMenus}
            >
              <span>{size} ml</span>
            </FilterOption>
          ))}
        </FilterPanel>
      </div>

      <div className={menuWrapClassName}>
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-label={query.sort === "catalog" ? "Choose a sort order" : `Sort, ${sortLabel}`}
          aria-expanded={openMenu === "sort"}
          aria-controls={sortMenuId}
          onClick={(event) => toggleMenu("sort", event)}
          className={triggerClass(query.sort !== "catalog")}
        >
          <HugeiconsIcon icon={Sorting01Icon} strokeWidth={1.8} data-icon="inline-start" />
          <span className={cn(compact && "truncate")}>{sortLabel}</span>
          <FilterChevron open={openMenu === "sort"} />
        </Button>
        <FilterPanel
          id={sortMenuId}
          label="Choose a sort order"
          open={openMenu === "sort"}
          className={cn("w-40", compact && "right-0 left-auto")}
        >
          {sortOptions.map((option) => (
            <FilterOption
              key={option.value}
              href={shopListingHref(withShopListingSort(query, option.value))}
              selected={query.sort === option.value}
              open={openMenu === "sort"}
              onSelect={closeMenus}
            >
              {option.label}
            </FilterOption>
          ))}
        </FilterPanel>
      </div>
    </div>
  );
}
