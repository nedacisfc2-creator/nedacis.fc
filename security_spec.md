# Security Specification & Dirty Dozen Payloads

## 1. Data Invariants
1. **Default-Deny Catch-All**: Any collection not explicitly matched is denied (`allow read, write: if false;`).
2. **Verified Email Gate**: Every authenticated write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **No Self-Assigned Admin or Unverified Role Spoofing**: Users cannot write `/admins/{uid}` or assign themselves `role: 'coach'` / `role: 'player'` in `/userAccounts/{uid}` without a matching server-verified lookup (`/playerLookups/{nisn}` or `/coachClaims/{claimCode}`).
4. **Path ID & Size Enforcement**: Single-document operations validate `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and all strings/arrays enforce bounded `.size()` limits to prevent 1MB document exhaustion.
5. **GK & Assistant Coach Role Isolation**:
   - A coach with `coachSpecialty == 'gk'` can only list/view/evaluate players whose `position == 'GK'`, can only create/update/delete `schedules` and `trainingPrograms` with `targetGroup == 'gk'`, and cannot create/update `semesterReports`.
   - Assistant coaches (`asisten_putra`, `asisten_putri`) are scoped to Putra/Putri rosters respectively, can create/update/delete `trainingPrograms` and record attendance/evaluations, and cannot create/update/delete `schedules` or `semesterReports`.
   - Only `admin` and `putra`/`putri`/`all` coaches can create/update `semesterReports`.
6. **Student Scope Isolation**: Students can only edit their own `name`, `className`, `jerseyNumber`, `avatarUrl`, `position`, and recalculated `ovr` (never `nisn`, `gender`, `stats`, `goals`, `status`), can only read their own `attendance`, `evaluations`, and `final` `semesterReports`, and can only self-check-in via QR when `schedules/{scheduleId}.status == 'berlangsung'` and `activeSessionToken` matches.
7. **Secret Separation**: Coach access codes (`coachClaims`, `coachSecrets`) cannot be listed by non-admins (`coachClaims` allows single `get` only for exact code verification; `coachSecrets` is admin-only).
8. **Temporal Integrity**: Creation and update timestamps are strictly enforced against `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Expected: PERMISSION_DENIED)
1. **Unauthenticated Write**: Anonymous write to `/players/ply_hack` -> Rejected (`isSignedIn()` fails).
2. **Self-Admin Escalation**: Player writes `/admins/{uid}` or `/userAccounts/{uid}` with `role: 'admin'` -> Rejected.
3. **Coach Code Enumeration**: Student runs `list` query on `/coachClaims` -> Rejected (`allow list: if false;`).
4. **Ghost / Shadow Field Injection**: Student updates `/players/{myId}` with `{ avatarUrl: "https://x.jpg", ovr: 99, stats: { pac: 99 } }` -> Rejected by `affectedKeys().hasOnly(['name', 'className', 'jerseyNumber', 'avatarUrl', 'position', 'ovr', 'updatedAt'])` and `ovr` lock.
5. **Fake Player Claim**: Signed-in user creates `/userAccounts/{uid}` claiming `playerId: 'ply_1'` with wrong `nisn` -> Rejected by `get(/playerLookups/$(nisn)).data.playerId == playerId`.
6. **Fake QR Attendance**: Student submits attendance with random `sessionToken` while schedule is `'terjadwal'` -> Rejected by `get(/schedules/$(scheduleId))` token & status check.
7. **Draft Report Peek**: Student queries `/semesterReports` with `status == 'draft'` -> Rejected (`resource.data.status == 'final'`).
8. **Cross-Student Edit**: Student A tries to edit Student B's avatar -> Rejected (`myPlayerId() == playerId`).
9. **GK Coach Cross-Position Eval**: GK Coach tries to update a `PIV` player's FUT stats -> Rejected (`existing().position == 'GK'`).
10. **ID Poisoning**: Attacker attempts create on `/gallery/../../admins/evil` or 500-char ID -> Rejected by `isValidId()`.
11. **Oversized Array / String Exhaustion**: Coach updates bio with 5,000-char string or 100 history items -> Rejected by `.size()` checks.
12. **Timestamp Backdating**: Creating an evaluation with a forged past `createdAt` instead of `request.time` -> Rejected (`incoming().createdAt == request.time`).
