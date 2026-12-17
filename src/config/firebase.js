import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getFirebaseWebConfig, resolveEnvironmentConfig } from "./envGuard.js";

export const envConfig = resolveEnvironmentConfig();

// Initialize Firebase only after Environment Guard passes
const app = initializeApp(getFirebaseWebConfig(envConfig));

// Initialize Firebase Authentication and get a reference to the service
export const auth = getAuth(app);

// Initialize Cloud Firestore and get a reference to the service
export const db = getFirestore(app);

if (envConfig.useEmulator) {
  connectAuthEmulator(auth, envConfig.authEmulatorUrl, { disableWarnings: true });
  connectFirestoreEmulator(db, envConfig.firestoreEmulatorHost, envConfig.firestoreEmulatorPort);
}

