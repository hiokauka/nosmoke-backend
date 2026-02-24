# Backend: Profile page (Firestore + optional image storage)

The **Profile** tab needs to read and write user profile data in Firestore, including **name**, **age**, **activity status**, and **profile picture**. Implement the following in your **backend repo**.

---

## 1. What the Profile page needs

| Data | Source today | Should live in |
|------|----------------|----------------|
| Name, age | GET `/api/users/me/onboarding` | Firestore (already in onboarding) |
| Profile picture | Local device only (AsyncStorage) | **Firestore** + **Firebase Storage** |
| Activity status (Active/Paused) | Local only (AsyncStorage) | **Firestore** |

So in the backend you need to:

1. **Return** `photoURL` and `activityStatus` when the app fetches profile (and keep returning name/age from onboarding).
2. **Accept** profile picture uploads, store the file in **Firebase Storage**, and save the download URL in Firestore.
3. **Accept** updates to `activityStatus` (and optionally name/age) and store them in Firestore.

---

## 2. Firestore shape (extend your existing `users` doc)

Use the same **`users`** collection, document ID = user id. Add (or ensure) these fields at the **top level** of the document:

| Field | Type | Notes |
|-------|------|--------|
| `email` | string | From auth |
| `displayName` | string | Optional |
| `photoURL` | string | **Profile picture URL** (from Storage after upload). Optional. |
| `activityStatus` | string | `"active"` or `"paused"`. Default `"active"` if missing. |
| `onboarding` | map | Same as before (name, age, cigarettesPerDay, …) |
| `updatedAt` | timestamp | Set on every update |

Name and age can stay inside `onboarding` (they’re already there from onboarding flow). The app will keep using GET onboarding for name/age and will use the new endpoints below for photo and activity.

---

## 3. Endpoints to implement

All require **Bearer token** and resolve the current user id.

### 3.1 GET `/api/users/me/profile`

**Purpose:** Return profile fields needed for the Profile tab (so the app doesn’t rely only on onboarding + local storage).

**Response (200 OK):**

```json
{
  "data": {
    "name": "Ali",
    "age": 28,
    "photoURL": "https://firebasestorage.googleapis.com/.../avatars%2FuserId.jpg",
    "activityStatus": "active"
  }
}
```

- **Implementation:** Read `users/<userId>` from Firestore.  
  - `name`, `age` from `onboarding.name`, `onboarding.age` (if present).  
  - `photoURL` from doc root (or null).  
  - `activityStatus` from doc root (default `"active"` if missing).  
- If the user doc doesn’t exist, return `200` with `{ "data": { "name": null, "age": null, "photoURL": null, "activityStatus": "active" } }` or similar.

---

### 3.2 PATCH `/api/users/me/profile`

**Purpose:** Update profile fields (activity status, and optionally name/age when you add “Personal details” later).

**Request body (camelCase):**

```json
{
  "activityStatus": "paused"
}
```

Optional later:

```json
{
  "activityStatus": "active",
  "name": "Ali",
  "age": 29
}
```

| Field | Type | Required | Allowed |
|-------|------|----------|--------|
| `activityStatus` | string | No | `"active"` \| `"paused"` |
| `name` | string | No | - |
| `age` | number | No | - |

**Response (200 OK):**

```json
{
  "success": true,
  "message": "Profile updated"
}
```

- **Implementation:** Validate body, then update `users/<userId>` in Firestore with the provided fields and `updatedAt: serverTimestamp()`. Use merge so you don’t overwrite other fields.

---

### 3.3 POST `/api/users/me/avatar` (profile picture upload)

**Purpose:** Accept an image file, upload it to **Firebase Storage**, save the public URL in Firestore, and return the URL.

**Request:**

- **Method:** `POST`
- **Content-Type:** `multipart/form-data`
- **Body:** one file field, e.g. `image` or `avatar` (the profile picture file).

**Response (200 OK):**

```json
{
  "success": true,
  "photoURL": "https://firebasestorage.googleapis.com/.../avatars%2FuserId.jpg"
}
```

**Implementation steps:**

1. **Auth:** Resolve user id from Bearer token.
2. **Parse:** Read the uploaded file from `multipart/form-data` (e.g. using `multer` in Node or your framework’s file upload API).
3. **Validate:** Optional: check file type (e.g. image/jpeg, image/png), max size (e.g. 5 MB).
4. **Storage:** Upload the file to **Firebase Storage**, e.g. path `avatars/<userId>.jpg` (or keep original extension). Make the object readable (e.g. get a public URL or use signed URL; for profile pics a public URL is common).
5. **Firestore:** Update `users/<userId>` with `photoURL: <that URL>` and `updatedAt: serverTimestamp()`.
6. **Response:** Return `{ success: true, photoURL: "<url>" }`.

If you don’t use Firebase Storage, you can use another storage (e.g. S3, Cloud Storage) and still save the resulting URL in Firestore the same way.

---

## 4. Summary: what to do in the backend repo

| Task | Details |
|------|--------|
| **Firestore** | In `users/<userId>` add (or keep) `photoURL`, `activityStatus`, and `updatedAt`. Name/age stay in `onboarding`. |
| **GET `/api/users/me/profile`** | Return `{ data: { name, age, photoURL, activityStatus } }` from Firestore. |
| **PATCH `/api/users/me/profile`** | Accept `activityStatus` (and optionally `name`, `age`). Update Firestore with merge. |
| **POST `/api/users/me/avatar`** | Accept multipart image → upload to Firebase Storage → save URL in Firestore `users/<userId>.photoURL` → return `{ success, photoURL }`. |
| **Firebase Storage** | Create a bucket (or use default), secure it (e.g. only backend or authenticated users can write). Store files e.g. under `avatars/<userId>.<ext>`. |

---

## 5. Frontend usage (after backend is ready)

Once these endpoints exist, the frontend will:

1. **On Profile load:** Call GET `/api/users/me/profile` and set name, age, photoURL, activityStatus from the response (and stop using AsyncStorage for photo and activity).
2. **On “Upload photo”:** Send the selected image to POST `/api/users/me/avatar`, then set `photoURL` from the response.
3. **On “Activity status” toggle:** Call PATCH `/api/users/me/profile` with `{ activityStatus: "active" | "paused" }`.

Name and age can continue to come from the onboarding API until you unify everything under GET profile; the backend can return the same name/age from the same Firestore doc.
