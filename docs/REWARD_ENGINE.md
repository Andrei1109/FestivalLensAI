# Reward Engine (Developer 2)

Code: `src/modules/rewards/`. SQL: `allocate_reward`, `redeem_reward`, `expire_reward_allocations` (migration `20261210140100`).

- **One active reward per challenge** (`PUT /challenges/{id}/reward`).
  - Stock can be raised.
  - Stock cannot be lowered below the allocated count (`422`).
  - Stock changes are recorded as `STOCK_CHANGED` events.
- **Allocation** happens after an approval: automatic, or through manual review.
  - It is transactional and idempotent per submission.
  - It respects per-user limits and maximum winners.
  - Inventory can never go negative (ADR-010).
  - Possible outcomes: `ALLOCATED`, `OUT_OF_STOCK`, `LIMIT_REACHED`, `NO_REWARD`, `NOT_ELIGIBLE`.
- **Codes** are derived from the allocation id with an HMAC and are never stored (ADR-011).
  - The format is `XXXX-XXXX-XXXX-XXXX` (Crockford base32, 80 bits).
  - Input is case-insensitive, and `O`/`I`/`L` are read as `0`/`1`.
- **Redemption** is done by any brand member (`POST /brands/{id}/rewards/redeem`).
  - It is atomic (row lock) and single-use.
  - Unknown codes and other brands' codes are indistinguishable.
  - Attempts are rate-limited per staff user, with a stricter limit on failures.
  - Each redemption is written to `reward_events` and to the audit log.
- **Expiry** uses `allocation_ttl_hours` and/or `redemption_expires_at`. The `challenge-maintenance` cron (every 5 min) expires allocations and, if `return_expired_to_stock` is set, returns them to stock.
- **Privacy:** brands see allocation statuses and counts, but no user identities and no codes.
