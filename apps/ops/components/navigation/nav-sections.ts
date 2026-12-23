import {
  Alert02Icon,
  Analytics01Icon,
  ChartHistogramIcon,
  CustomerSupportIcon,
  DashboardSquare01Icon,
  DeliveryTruck01Icon,
  DiscountTag01Icon,
  DropletIcon,
  File01Icon,
  Invoice01Icon,
  Layers01Icon,
  LockPasswordIcon,
  MoneyBag01Icon,
  Package01Icon,
  PackageOpenIcon,
  PerfumeIcon,
  Settings02Icon,
  ShoppingBag02Icon,
  StarIcon,
  Store01Icon,
  UserGroupIcon,
  WarehouseIcon,
} from "@hugeicons/core-free-icons";
import type { IconType } from "@astryxdesign/core/Icon";
import { hugeIcon } from "@/components/astryx/huge-icon";
import {
  hasOpsCapability,
  type OpsCapability,
  type OpsRole,
} from "@/lib/ops-access";

export type NavSectionId = "sell" | "stock" | "website" | "money";

export type NavItem = {
  href: string;
  label: string;
  icon: IconType;
  capability: OpsCapability;
  /** Other and older words people type for this page in ⌘K. */
  keywords: readonly string[];
};

export type NavSection = {
  id: NavSectionId;
  title: string;
  icon: IconType;
  items: readonly NavItem[];
};

const sections: readonly NavSection[] = [
  {
    id: "sell",
    title: "Sell",
    icon: hugeIcon(ShoppingBag02Icon),
    items: [
      { href: "/dashboard", label: "Home", icon: hugeIcon(DashboardSquare01Icon), capability: "dashboard.view", keywords: ["dashboard", "start"] },
      { href: "/sales/new", label: "New sale", icon: hugeIcon(ShoppingBag02Icon), capability: "sales.complete", keywords: ["sell", "counter", "bill", "till", "pos"] },
      { href: "/commerce/orders", label: "Online orders", icon: hugeIcon(DeliveryTruck01Icon), capability: "commerce.view", keywords: ["storefront orders", "website orders", "shipments", "courier", "delivery", "refunds", "to pack"] },
      { href: "/invoices", label: "Invoices", icon: hugeIcon(File01Icon), capability: "invoices.view", keywords: ["bills", "drafts", "receipts"] },
      { href: "/customers", label: "Customers", icon: hugeIcon(UserGroupIcon), capability: "customers.view", keywords: ["people", "contacts", "clients", "buyers"] },
    ],
  },
  {
    id: "stock",
    title: "Stock",
    icon: hugeIcon(WarehouseIcon),
    items: [
      { href: "/products", label: "Perfumes", icon: hugeIcon(PerfumeIcon), capability: "catalog.view", keywords: ["products", "product", "catalog", "catalogue", "prices", "fragrances"] },
      { href: "/stock", label: "Bottles", icon: hugeIcon(Package01Icon), capability: "stock.view", keywords: ["stock", "inventory", "finished stock", "returns", "sku"] },
      { href: "/stock/oil", label: "Oil", icon: hugeIcon(DropletIcon), capability: "stock.view", keywords: ["oil lots", "perfume oil", "concentrate"] },
      { href: "/stock/supplies", label: "Packaging and base", icon: hugeIcon(PackageOpenIcon), capability: "stock.view", keywords: ["supplies", "boxes", "empty bottles", "base mixture"] },
      { href: "/stock/low", label: "What to buy", icon: hugeIcon(Alert02Icon), capability: "stock.view", keywords: ["low stock", "reorder", "shortage", "buy"] },
      { href: "/series", label: "Series and sizes", icon: hugeIcon(Layers01Icon), capability: "catalog.view", keywords: ["collections", "recipe", "oil share", "sizes"] },
    ],
  },
  {
    id: "website",
    title: "Website",
    icon: hugeIcon(Store01Icon),
    items: [
      { href: "/commerce", label: "Website overview", icon: hugeIcon(Store01Icon), capability: "commerce.view", keywords: ["storefront", "commerce", "shop"] },
      { href: "/commerce/catalog", label: "Website perfumes", icon: hugeIcon(PerfumeIcon), capability: "catalog.manage-commercials", keywords: ["storefront catalog", "publish", "publication", "photos", "listings"] },
      { href: "/commerce/support", label: "Messages and returns", icon: hugeIcon(CustomerSupportIcon), capability: "commerce.support.manage", keywords: ["support", "contact", "returns", "help"] },
      { href: "/commerce/reviews", label: "Reviews", icon: hugeIcon(StarIcon), capability: "commerce.reviews.moderate", keywords: ["ratings", "moderation", "stars"] },
      { href: "/commerce/settings", label: "Website settings", icon: hugeIcon(Settings02Icon), capability: "commerce.release-gates.manage", keywords: ["release gates", "storefront settings", "switches", "launch"] },
    ],
  },
  {
    id: "money",
    title: "Money",
    icon: hugeIcon(MoneyBag01Icon),
    items: [
      { href: "/payments", label: "Payments received", icon: hugeIcon(MoneyBag01Icon), capability: "payments.record", keywords: ["cash", "upi", "receipts", "money received"] },
      { href: "/invoices/ar", label: "Unpaid invoices", icon: hugeIcon(Invoice01Icon), capability: "finance.view", keywords: ["ar", "accounts receivable", "owed", "debt", "late", "overdue", "credit"] },
      { href: "/reports", label: "Reports", icon: hugeIcon(Analytics01Icon), capability: "finance.view", keywords: ["analytics", "sales report", "best sellers"] },
      { href: "/finance", label: "Profit and stock value", icon: hugeIcon(ChartHistogramIcon), capability: "finance.view", keywords: ["finance", "margin", "revenue", "inventory value"] },
    ],
  },
];

/** Pages with no menu item, found through ⌘K only. */
export type SearchOnlyPage = Omit<NavItem, "capability">;

const searchOnlyPages: readonly NavItem[] = [
  { href: "/invoices/new", label: "New draft", icon: hugeIcon(File01Icon), capability: "invoices.draft", keywords: ["new invoice", "create invoice", "quote", "bill"] },
  { href: "/customers/new", label: "New customer", icon: hugeIcon(UserGroupIcon), capability: "customers.create", keywords: ["add customer", "create customer"] },
  { href: "/products/new", label: "New perfume", icon: hugeIcon(PerfumeIcon), capability: "catalog.manage-commercials", keywords: ["add perfume", "create product"] },
  { href: "/commerce/promotions", label: "Discount codes", icon: hugeIcon(DiscountTag01Icon), capability: "commerce.promotions.manage", keywords: ["promotions", "coupons", "offers"] },
  { href: "/settings/security", label: "Security", icon: hugeIcon(LockPasswordIcon), capability: "security.self", keywords: ["password", "two-factor", "2fa", "authenticator", "settings"] },
  { href: "/settings/staff", label: "Staff access", icon: hugeIcon(UserGroupIcon), capability: "security.staff.manage", keywords: ["team", "users", "invite", "employees", "settings"] },
];

export function searchOnlyPagesForRole(role: OpsRole): SearchOnlyPage[] {
  return searchOnlyPages.filter((page) => hasOpsCapability(role, page.capability));
}

/** Sections and destinations this role may open; empty sections are dropped. */
export function navSectionsForRole(role: OpsRole): NavSection[] {
  return sections.flatMap((section) => {
    const items = section.items.filter((item) =>
      hasOpsCapability(role, item.capability),
    );
    return items.length > 0 ? [{ ...section, items }] : [];
  });
}

export function isNavItemActive(pathname: string, href: string) {
  if (href === "/stock") return pathname === "/stock";
  if (href === "/commerce") return pathname === "/commerce";
  if (href === "/invoices") {
    return (
      pathname === "/invoices" ||
      (pathname.startsWith("/invoices/") && !pathname.startsWith("/invoices/ar"))
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The section whose destination matches the current route, if any. */
export function navSectionForPath(
  sectionList: readonly NavSection[],
  pathname: string,
): NavSection | undefined {
  return sectionList.find((section) =>
    section.items.some((item) => isNavItemActive(pathname, item.href)),
  );
}
