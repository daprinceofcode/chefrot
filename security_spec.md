# ChefRot Security Specification (Phase 0 TDD)

## Data Invariants
1. Every document in `/users/{uid}/recipes`, `/users/{uid}/collections`, `/users/{uid}/mealPlan`, and `/users/{uid}/groceryItems` is strictly owned by `uid` (`ownerId == uid == request.auth.uid`).
2. All writes require an authenticated user with `request.auth.token.email_verified == true`.
3. Document IDs must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. `ownerId` and `createdAt` are immutable on update; `createdAt` equals `request.time` on create; `updatedAt` equals `request.time` on create/update.
5. Arrays (`ingredients`, `steps`, `tags`, `collectionIds`, `sourceRecipeIds`, `sourceRecipeTitles`) are strictly bounded in size, and strings have explicit max lengths.
6. Every update uses action-based `affectedKeys().hasOnly(...)` gates wrapped in `isValid[Entity](incoming())`.
7. Unmatched paths are denied by the top-level default-deny rule.

## Dirty Dozen Adversarial Payloads
1. **Cross-user read**: User A calls `get` on `/users/{userB}/recipes/r1` -> `PERMISSION_DENIED`.
2. **Cross-user list**: User A queries `/users/{userB}/recipes` -> `PERMISSION_DENIED`.
3. **Spoofed ownerId**: User A creates `/users/{userA}/recipes/r1` with `ownerId: userB` -> `PERMISSION_DENIED`.
4. **Unverified email**: User with `email_verified: false` writes a recipe -> `PERMISSION_DENIED`.
5. **Shadow field on create**: User A creates a recipe containing `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Shadow field on update**: User A updates a recipe adding `ghostField: "hack"` -> `PERMISSION_DENIED`.
7. **Mutate immutable ownerId**: User A updates `ownerId` on their own recipe -> `PERMISSION_DENIED`.
8. **Backdated createdAt**: User A creates a recipe with a past timestamp instead of `request.time` -> `PERMISSION_DENIED`.
9. **Oversized title/string**: User A creates a recipe with a 2,000-character title -> `PERMISSION_DENIED`.
10. **Unbounded ingredients array**: User A creates a recipe with 120 ingredients -> `PERMISSION_DENIED`.
11. **Malformed document ID**: User A creates `/users/{userA}/recipes/bad$id!@#` -> `PERMISSION_DENIED`.
12. **Invalid aisle enum**: User A creates a grocery item with `aisle: "Hardware"` -> `PERMISSION_DENIED`.

## ImportReport Invariants
1. Only verified whitelisted users can create `/importReports/{reportId}`, with `reporterUid == request.auth.uid`, `reporterEmail == request.auth.token.email.lower()`, `status == 'open'`, and server timestamps `createdAt == updatedAt == request.time`.
2. Non-admin users cannot `list`, `update`, or `delete` `/importReports`, and can only `get` their own report (`existing().reporterUid == request.auth.uid`).
3. Only the verified root admin (`jaccossetty@gmail.com`) can `list` all reports, toggle `status` between `'open'` and `'resolved'` (via `affectedKeys().hasOnly(['status', 'updatedAt'])`), or `delete` reports.
4. `reporterUid`, `reporterEmail`, and `createdAt` are immutable on update.
5. `description` is bounded to 5–1500 chars; `sourceUrl` <= 1000 chars; `recipeTitle` <= 160 chars; `captionSnippet` <= 1000 chars.
6. Spoofed `reporterEmail`, pre-resolved `status: 'resolved'` on create, or shadow fields on create/update are rejected (`PERMISSION_DENIED`).
