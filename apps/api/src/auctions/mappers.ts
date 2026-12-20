import type { BidHistoryItem, PublicAuction } from "@gem/contracts";
import type { Auction } from "../db/schema.js";

export function toPublicAuction(row: Auction, bidCount: number, isSeller = false): PublicAuction {
  return {
    id: row.id,
    gemId: row.gemId,
    status: row.status,
    currency: row.currency,
    startPrice: row.startPrice,
    reservePrice: row.reserveHidden && !isSeller ? null : row.reservePrice,
    reserveHidden: row.reserveHidden,
    minIncrement: row.minIncrement,
    startAt: row.startAt,
    endAt: row.endAt,
    highestBid: row.highestBid,
    bidCount,
    antiSnipeWindowSeconds: row.antiSnipeWindowSeconds,
    antiSnipeExtendSeconds: row.antiSnipeExtendSeconds,
  };
}

export function toBidHistoryItem(row: {
  id: string;
  amount: number;
  createdAt: Date;
  bidderDisplayName: string;
}): BidHistoryItem {
  return {
    id: row.id,
    amount: row.amount,
    createdAt: row.createdAt,
    bidderDisplayName: row.bidderDisplayName,
  };
}
