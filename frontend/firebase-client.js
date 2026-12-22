// Firebase Web Modular SDK helper (zero-build CDN ESM)
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js";
import {
    getAuth,
    GoogleAuthProvider,
    signInWithPopup,
    signOut
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js";
import {
    getFirestore,
    doc,
    getDocFromServer
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js";

const OperationType = {
    CREATE: "create",
    UPDATE: "update",
    DELETE: "delete",
    LIST: "list",
    GET: "get",
    WRITE: "write"
};

let initPromise = null;
let cached = null;

export async function getFirebaseServices() {
    if (cached) return cached;
    if (!initPromise) {
        initPromise = (async () => {
            const res = await fetch("/firebase-applet-config.json", { credentials: "same-origin" });
            if (!res.ok) {
                throw new Error("ফায়ারবেস কনফিগারেশন লোড করা যায়নি।");
            }
            const firebaseConfig = await res.json();
            const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
            const auth = getAuth(app);
            const db = firebaseConfig.firestoreDatabaseId
                ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
                : getFirestore(app);
            const googleProvider = new GoogleAuthProvider();
            googleProvider.setCustomParameters({ prompt: "select_account" });

            cached = { app, auth, db, googleProvider, config: firebaseConfig };
            if (firebaseConfig.firestoreDatabaseId) {
                testConnection(db);
            }
            return cached;
        })();
    }
    return initPromise;
}

export async function testConnection(db) {
    try {
        await getDocFromServer(doc(db, "test", "connection"));
    } catch (error) {
        if (error instanceof Error && error.message.includes("the client is offline")) {
            console.error("Please check your Firebase configuration.");
        }
    }
}

export function handleFirestoreError(auth, error, operationType, path) {
    const errInfo = {
        error: error instanceof Error ? error.message : String(error),
        authInfo: {
            userId: auth?.currentUser?.uid || null,
            email: auth?.currentUser?.email || null,
            emailVerified: auth?.currentUser?.emailVerified ?? null,
            isAnonymous: auth?.currentUser?.isAnonymous ?? null,
            tenantId: auth?.currentUser?.tenantId || null,
            providerInfo: auth?.currentUser?.providerData?.map((p) => ({
                providerId: p.providerId,
                email: p.email
            })) || []
        },
        operationType,
        path
    };
    console.error("Firestore Error:", JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
}

export async function signInWithGooglePopup() {
    const res = await fetch("/firebase-applet-config.json", { credentials: "same-origin", cache: "no-cache" });
    if (!res.ok) {
        throw new Error("ফায়ারবেস কনফিগারেশন লোড করা যায়নি।");
    }
    const firebaseConfig = await res.json();
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    const auth = getAuth(app);
    const googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: "select_account" });
    const result = await signInWithPopup(auth, googleProvider);
    const idToken = await result.user.getIdToken();
    return {
        user: result.user,
        idToken
    };
}

export async function firebaseSignOut() {
    try {
        const { auth } = await getFirebaseServices();
        await signOut(auth);
    } catch (e) {
        // ignore signOut errors
    }
}

export { OperationType };
