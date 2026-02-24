# Backend: New user onboarding (smoking behaviour)

**Only applicable for new users.** After a user creates an account, the app sends the onboarding answers to your backend. Implement the following in your **backend repo**.

**User and onboarding data must be stored in Firestore.**

---

## 1. Auth

All endpoints require a valid **Bearer token** (the token returned by `/api/auth/login`, `/api/auth/signup`, or `/api/auth/google`).

- Header: `Authorization: Bearer <token>`
- If missing or invalid: respond with `401 Unauthorized`.

---

## 2. GET `/api/users/me/onboarding`

**Purpose:** Check if the current user has already completed the onboarding questionnaire.

- If **completed**: return `200 OK` with the stored profile so the app can skip the form and go to the main app.
- If **not completed**: return `404 Not Found` or `200 OK` with `{ "data": null }`. The frontend will then show the onboarding form.

**Response (200 OK) when profile exists:**

```json
{
  "data": {
    "name": "Ali",
    "age": 28,
    "cigarettesPerDay": "6-10",
    "firstCigaretteTime": "6_30",
    "yearsSmoking": 10,
    "spendPerDayRm": 14,
    "whyQuit": "health",
    "motivationLevel": 4,
    "whenQuit": "within_7_days",
    "situationMost": "stress"
  }
}
```

**When no profile yet:** `404` or `200 OK` with `{ "data": null }`.

---

## 3. POST `/api/users/me/onboarding`

**Purpose:** Save the new user’s onboarding answers (called when they tap “Start my journey” on the result screen).

**Request body (camelCase):**

```json
{
  "name": "Ali",
  "age": 28,
  "cigarettesPerDay": "6-10",
  "firstCigaretteTime": "6_30",
  "yearsSmoking": 10,
  "spendPerDayRm": 14,
  "whyQuit": "health",
  "motivationLevel": 4,
  "whenQuit": "within_7_days",
  "situationMost": "stress"
}
```

| Field | Type | Required | Allowed values / notes |
|-------|------|----------|------------------------|
| `name` | string | Yes | - |
| `age` | number | Yes | - |
| `cigarettesPerDay` | string | Yes | `"1-5"` \| `"6-10"` \| `"11-20"` \| `"21-30"` \| `"30+"` |
| `firstCigaretteTime` | string | Yes | `"within_5"` \| `"6_30"` \| `"31_60"` \| `"after_60"` |
| `yearsSmoking` | number | Yes | - |
| `spendPerDayRm` | number | Yes | Money in RM per day |
| `whyQuit` | string | Yes | `"health"` \| `"save_money"` \| `"family"` \| `"fitness"` \| `"personal_goal"` |
| `motivationLevel` | number | Yes | 1–5 (1 = Not ready, 5 = Very determined) |
| `whenQuit` | string | Yes | `"today"` \| `"within_7_days"` \| `"within_30_days"` |
| `situationMost` | string | Yes | `"stress"` \| `"habit"` \| `"after_meals"` \| `"social"` \| `"boredom"` |

**Response (200 OK):**

```json
{
  "success": true,
  "message": "Onboarding saved"
}
```

On validation error: `400 Bad Request` with a clear `message`.

---

## 4. What to do in the backend repo

1. **Auth middleware**  
   Protect `/api/users/me/*` (or your equivalent) with Bearer token validation and resolve the current user id.

2. **GET `/api/users/me/onboarding`**  
   - Use the authenticated user id.  
   - Load the onboarding record from your DB.  
   - If found: return `{ "data": <profile> }` (same shape as above).  
   - If not found: return `404` or `{ "data": null }`.

3. **POST `/api/users/me/onboarding`**  
   - Use the authenticated user id.  
   - Validate the body (required fields, allowed enums, `motivationLevel` 1–5).  
   - Store one onboarding record per user (create or update by user id).  
   - Return `{ "success": true, "message": "Onboarding saved" }`.

4. **Firestore**  
   - Use Firestore as the database. See [§ 6. Firestore structure](#6-firestore-structure) below for collection names and document shape.

5. **Using the data later**  
   - You can compute addiction score, recommended plan, money saved, etc. on the backend if you want (e.g. for API or analytics).  
   - The app currently computes the result screen (addiction level, money saved, recommended plan) on the frontend; backend only needs to **store** the raw answers.

---

## 6. Firestore structure

All user and onboarding information must be saved in **Firestore**.

### Option A: One collection `users` (recommended)

- **Collection:** `users`
- **Document ID:** the authenticated user’s id (e.g. Firebase Auth `uid` or your backend user id).
- **Document fields:** store both basic user info and onboarding in the same document, or keep onboarding in a subcollection (see Option B).

**Single-document shape (user + onboarding in one doc):**

| Field | Type | Notes |
|-------|------|--------|
| `email` | string | From auth |
| `displayName` | string | Optional |
| `photoURL` | string | Optional |
| `onboarding` | map (object) | Present only after onboarding is completed |
| `onboarding.name` | string | |
| `onboarding.age` | number | |
| `onboarding.cigarettesPerDay` | string | `"1-5"` \| `"6-10"` \| … |
| `onboarding.firstCigaretteTime` | string | `"within_5"` \| `"6_30"` \| … |
| `onboarding.yearsSmoking` | number | |
| `onboarding.spendPerDayRm` | number | |
| `onboarding.whyQuit` | string | |
| `onboarding.motivationLevel` | number | 1–5 |
| `onboarding.whenQuit` | string | |
| `onboarding.situationMost` | string | |
| `onboarding.completedAt` | timestamp | Server timestamp when POST ran |
| `createdAt` | timestamp | When user was created |
| `updatedAt` | timestamp | Last update |

- **GET `/api/users/me/onboarding`:**  
  - Get document `users/<userId>`.  
  - If `onboarding` exists (and has required fields), return `{ "data": onboarding }`.  
  - Otherwise return 404 or `{ "data": null }`.

- **POST `/api/users/me/onboarding`:**  
  - Validate body, then set `users/<userId>` with `onboarding: { ...payload, completedAt: serverTimestamp() }` (use `set` with merge or `update` so you don’t overwrite `email`, etc.).

### Option B: Separate collection `onboarding`

- **Collection:** `onboarding`
- **Document ID:** the user id (same as in auth).

**Document fields:**

| Field | Type |
|-------|------|
| `userId` | string |
| `name` | string |
| `age` | number |
| `cigarettesPerDay` | string |
| `firstCigaretteTime` | string |
| `yearsSmoking` | number |
| `spendPerDayRm` | number |
| `whyQuit` | string |
| `motivationLevel` | number |
| `whenQuit` | string |
| `situationMost` | string |
| `completedAt` | timestamp |

- **GET:** `onboarding.doc(userId).get()` → if exists, return `{ "data": doc.data() }`, else 404 / `{ "data": null }`.
- **POST:** Validate, then `onboarding.doc(userId).set({ ...payload, userId, completedAt: serverTimestamp() }, { merge: true })`.

Use **camelCase** for field names in Firestore to match the API payload and avoid extra mapping.

---

## 7. Summary: frontend vs backend

| What | Where |
|------|--------|
| Show 5 sections, 10 questions | **Frontend** – `app/onboarding.tsx` |
| Validate inputs, “See my result” | **Frontend** |
| Compute addiction score, result screen, “Start my journey” | **Frontend** |
| Send answers to backend on “Start my journey” | **Frontend** – `submitOnboardingProfile()` |
| **Check if onboarding done (GET)** | **Backend** – `GET /api/users/me/onboarding` |
| **Save answers (POST)** | **Backend** – `POST /api/users/me/onboarding` |
| **Store in Firestore, link to user** | **Backend** (Firestore) |
| Optional: compute addiction/plan on server | **Backend** (for APIs or reporting) |

Flow: **New user** = no onboarding record yet. After sign-up or sign-in, app goes to `/onboarding`. If GET returns a profile → redirect to app. If not → show form → user taps “See my result” (frontend) → then “Start my journey” → frontend calls POST → backend saves → app navigates to main app.
