# Backend: Plan generation (combined profile + intake)

Plan generation uses **onboarding profile data** (long-term) and **intake data** (quit date + AI follow-up answers) together. The app sends one combined request.

---

## 1. POST `/api/plan/generate`

**Purpose:** Generate a quit plan from the user’s **onboarding profile** and **intake** (quit date + extra questions).

**Headers:**

- `Content-Type: application/json`
- `x-user-id`: authenticated user id (e.g. Firebase UID)

**Request body (current shape sent by the app):**

The frontend builds a flat body from onboarding + intake:

- **From onboarding (long-term profile):** `name`, `age`, `gender`, `cigarettesPerDay`, `firstCigaretteTime`, `yearsSmoking`, `spendPerDayRm`, `whyQuit`, `motivationLevel`, `situationMost`
- **From intake:** `quitDate`, `extraQuestions` (AI-generated follow-up answers)

Example:

```json
{
  "name": "Ali",
  "gender": "male",
  "age": "28",
  "cigarettesPerDay": 8,
  "quitDate": "2025-03-01",
  "triggers": ["stress"],
  "motivation": "health",
  "locale": "en-US",
  "timezone": "UTC",
  "extraQuestions": [
    { "key": "some_ai_key", "value": "user answer" }
  ]
}
```

- `cigarettesPerDay` is sent as a number (derived from the onboarding range, e.g. "6-10" → 8).
- `triggers` is derived from onboarding `situationMost` (e.g. single value or comma-separated).
- `motivation` is derived from onboarding `whyQuit`.

**What to do in the backend:**

1. **Accept this combined shape.** Do not rely on the old intake-only structure (e.g. profile fields only coming from an intake form).
2. **Plan generation and AI prompts** should use:
   - Long-term profile: name, age, gender, cigarettesPerDay, firstCigaretteTime, yearsSmoking, spendPerDayRm, whyQuit, motivationLevel, situationMost (from onboarding or from the request body).
   - Intake: quitDate, extraQuestions.
3. Remove assumptions that profile data (name, gender, age, cigs, triggers, motivation) comes only from intake; it now comes from onboarding, with intake supplying quit date and AI extras.

---

## 2. Data flow summary

| Data | Source | Used in plan |
|------|--------|--------------|
| name, age, gender, cigarettesPerDay, firstCigaretteTime, yearsSmoking, spendPerDayRm, whyQuit, motivationLevel, situationMost | **Onboarding** (long-term profile) | Yes |
| quitDate | **Intake** | Yes |
| extraQuestions | **Intake** (AI follow-ups) | Yes |

The app fetches onboarding via `GET /api/users/me/onboarding` when the user returns from the intake screen, then combines it with the intake draft (quit date + aiExtras) and sends one `POST /api/plan/generate` request.
