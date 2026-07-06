export interface Product {
  name: string;
  price: string;
  link: string;
  marketplace: string;
  image?: string;
  rating?: number;
  feedbacks?: number;
  brand?: string;
  category?: string;
  updatedAt?: string;
}

export interface DbProduct extends Product {
  id: number;
  url_hash: string;
}

export interface PriceChange {
  name: string;
  link: string;
  image?: string;
  oldPrice: string;
  newPrice: string;
  discountPct: number;
  discountAbs: number;
  marketplace: string;
  detectedAt: string;
}

export interface LogEntry {
  timestamp: string;
  message: string;
  type: 'info' | 'error' | 'success';
}

export interface ParseResult {
  marketplace: string;
  url: string;
  marketplaceKey: string;
  products: Product[];
  totalCached?: number;
  priceChanges?: PriceChange[];
  error?: string;
}

export type MarketplaceKey = 'wildberries' | 'ozon' | 'avito';

export interface ParseRequest {
  url: string;
}
