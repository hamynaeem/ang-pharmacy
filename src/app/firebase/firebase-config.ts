export interface PharmacyFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

declare global {
  interface Window {
    PHARMACY_FIREBASE_CONFIG?: PharmacyFirebaseConfig;
  }
}

export const firebaseConfig = typeof window === 'undefined'
  ? undefined
  : window.PHARMACY_FIREBASE_CONFIG;

export const firebaseConfigured = Boolean(
  firebaseConfig
  && Object.values(firebaseConfig).every((value) => typeof value === 'string' && value.trim().length > 0)
);
