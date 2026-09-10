import catalog from "@/data/catalog.json";

export type ProductImage = {
  src: string;
  alt: string;
};

export type ProductVariant = {
  id: number;
  title: string;
  price: number;
  compare_at_price: number | null;
  available: boolean;
  sku: string | null;
  inventory_quantity: number | null;
};

export type Product = {
  id: number;
  title: string;
  handle: string;
  vendor: string;
  product_type: string;
  tags: string[];
  created_at: string | null;
  published_at: string | null;
  body: string;
  images: ProductImage[];
  variants: ProductVariant[];
  collections: string[];
  price: number;
  compare_at_price: number | null;
  available: boolean;
  platforms: string[];
  image: string | null;
};

export type Collection = {
  id: number;
  title: string;
  handle: string;
  description: string;
  products_count: number;
  image: string | null;
  products: string[];
};

const products = catalog.products as Product[];
const collections = catalog.collections as Collection[];

const productByHandle = new Map(products.map((product) => [product.handle, product]));
const collectionByHandle = new Map(collections.map((collection) => [collection.handle, collection]));

export const NAV_PLATFORMS = [
  {
    label: "R32",
    handle: "nissan-skyline-r32",
    blurb: "BNR32 carbon and hard-to-find plastic.",
  },
  {
    label: "R33",
    handle: "nissan-skyline-r33",
    blurb: "Series 3 lips, grilles, and shared R34 carbon.",
  },
  {
    label: "R34",
    handle: "nissan-skyline-r34",
    blurb: "Dry carbon Z-Tune panels, airboxes, and plastic restorations.",
  },
  {
    label: "S15",
    handle: "s15",
    blurb: "Aero bars, skirts, pods, and OEM-style wings.",
  },
  {
    label: "Supra",
    handle: "supra",
    blurb: "JZA80 wings, skirts, and rear pods.",
  },
] as const;

export const PRIMARY_COLLECTIONS = [
  "nissan-skyline-r34",
  "carbon-fibre-parts",
  "s15",
  "nissan-skyline-r32",
  "nissan-skyline-r33",
  "supra",
  "new-releases",
  "bumpers",
  "bonnets",
  "skirts-pods",
  "interior",
  "coming-soon",
];

export function getProducts() {
  return products;
}

export function getCollections() {
  return collections
    .filter((collection) => collection.products.length > 0)
    .sort((a, b) => PRIMARY_COLLECTIONS.indexOf(a.handle) - PRIMARY_COLLECTIONS.indexOf(b.handle));
}

export function getProduct(handle: string) {
  return productByHandle.get(handle) ?? null;
}

export function getCollection(handle: string) {
  return collectionByHandle.get(handle) ?? null;
}

export function getCollectionProducts(handle: string) {
  const collection = getCollection(handle);
  if (!collection) return [];
  return collection.products
    .map((handle) => productByHandle.get(handle))
    .filter((product): product is Product => Boolean(product));
}

export function getFeaturedProducts() {
  const preferred = [
    "r34-gtr-z-tune-dry-carbon-bonnet",
    "pre-order-r34-gtr-z-tune-dry-carbon-bumper",
    "r34-gtr-z-tune-fenders-dry-carbon",
    "r34-gtr-z-tune-dry-carbon-front-diffuser",
    "pre-order-r34-gtr-100-carbon-fibre-airbox",
    "s15-oem-aero-style-wing",
    "jza80-trd-wing",
    "r32-gtr-carbon-y-pipe",
  ];
  const featured = preferred
    .map((handle) => productByHandle.get(handle))
    .filter((product): product is Product => Boolean(product));
  if (featured.length >= 8) return featured;
  const extras = products.filter((product) => !featured.includes(product)).slice(0, 8 - featured.length);
  return [...featured, ...extras];
}

export function searchProducts(query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return products;
  return products.filter((product) => {
    const haystack = [
      product.title,
      product.body,
      product.platforms.join(" "),
      product.collections.join(" "),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function getRelatedProducts(product: Product, limit = 4) {
  const scored = products
    .filter((candidate) => candidate.handle !== product.handle)
    .map((candidate) => {
      const sharedCollections = candidate.collections.filter((handle) =>
        product.collections.includes(handle)
      ).length;
      const sharedPlatforms = candidate.platforms.filter((platform) =>
        product.platforms.includes(platform)
      ).length;
      return { candidate, score: sharedCollections * 2 + sharedPlatforms };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.candidate.price - b.candidate.price);
  return scored.slice(0, limit).map((entry) => entry.candidate);
}

export function shopifyImage(src: string, width = 1200) {
  if (!src) return src;
  const url = new URL(src);
  url.searchParams.set("width", String(width));
  return url.toString();
}
