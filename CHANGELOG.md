# Changelog

## 1.0.7

- Compare editable fictional clauses and see the source line for a formatting error.

## 1.0.6

- Keep baselines for the 30 most recently reviewed URLs in review order, even if the system clock moves backward.

## 1.0.5

- Reuse the current review when comparing terms. When a legacy baseline contains only NULs and whitespace, show all readable clauses as additions and save the new complete review.
- Reject unreadable captures before they replace the last snapshot. Keep Unicode pairs intact at clause, capture and page metadata limits.
- Show before and after wording in the website sample, with links to the current source and a separate list of unchanged clauses.

## 1.0.4

- Highlight quoted text in the full source and let readers return to the cited takeaway.
- Update the locked css-what dependency to 8.1.0 to resolve three audit findings.

## 1.0.3

- Deliver the Windows per-user private-state location and permission checks already present in source. Keep older stores untouched and document migration and pairing rotation.
- Align the MCP, unpacked extension and website installation with one verified release tag and its matching Windows pairing instructions.
- Correct dependency notices, private backup locations and custom bridge-port guidance while preserving dated verification records.

## 1.0.2

- Update the MCP SDK, linkedom, zod, and their resolved dependencies.
- Retain the 1.0.1 bridge protocol and matching service and extension packaging.

## 1.0.1

- Encrypt and authenticate extension captures and shared MCP responses with the existing local pairing key, separate directional keys, and one-use server challenges.
- Reject legacy plaintext bridge clients and document upgrading the MCP and extension together, plus pairing rotation if the earlier listener was untrusted.
- Add regressions for local port squatting, listener replacement, replay, tampering, wrong pairing keys, and legitimate shared sessions.

## 1.0.0

- Publish matching 1.0.0 local MCP and unpacked browser extension source packages with MIT licensing and checksums.
- Apply available MCP SDK and browser-test dependency updates.
- Preserve malformed saved history and explain how to restore a backup before comparing.
- Document supported installation, source citations, complete-review comparison, identity pairing and private history recovery.
- Verify the downloaded source and extension packages before main-only release publication.
