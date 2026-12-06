-- Points system, part 1 (approved 2026-12-06). New ledger reasons, in their own
-- migration because a new enum value can't be used in the transaction that
-- adds it.
--
--   revoked         takes back an earlier award (a deleted or hidden review)
--   voucher_redeem  points spent on a beta-test voucher
--   voucher_refund  points back when a voucher code ran out unused

alter type public.point_reason add value if not exists 'revoked';
alter type public.point_reason add value if not exists 'voucher_redeem';
alter type public.point_reason add value if not exists 'voucher_refund';
