import { Injectable } from '@angular/core';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getFunctions, type Functions } from 'firebase/functions';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { firebaseConfig, firebaseConfigured } from '../firebase/firebase-config';

@Injectable({ providedIn: 'root' })
export class FirebaseService {
  readonly configured = firebaseConfigured;

  private appInstance?: FirebaseApp;

  app(): FirebaseApp | null {
    if (!this.configured || !firebaseConfig) return null;
    this.appInstance ??= getApps().length ? getApp() : initializeApp(firebaseConfig);
    return this.appInstance;
  }

  auth(): Auth | null {
    const app = this.app();
    return app ? getAuth(app) : null;
  }

  firestore(): Firestore | null {
    const app = this.app();
    return app ? getFirestore(app) : null;
  }

  storage(): FirebaseStorage | null {
    const app = this.app();
    return app ? getStorage(app) : null;
  }

  functions(): Functions | null {
    const app = this.app();
    return app ? getFunctions(app) : null;
  }

  requireConfigured(): void {
    if (!this.configured) {
      throw new Error('Firebase is not configured. Add your project settings to the deployment configuration.');
    }
  }
}
