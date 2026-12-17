import { Injectable } from '@angular/core';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword
} from 'firebase/auth';
import type { User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import { SessionService } from './session.service';
import type { User } from '../models/user.model';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private initialized = false;
  private ready: Promise<void> = Promise.resolve();

  constructor(private session: SessionService, private firebase: FirebaseService) {}

  initialize(): void {
    if (this.initialized || !this.firebase.configured) return;
    this.initialized = true;
    const auth = this.firebase.auth();
    const store = this.firebase.firestore();
    if (!auth || !store) return;

    this.ready = new Promise((resolve) => {
      onAuthStateChanged(auth, (firebaseUser) => {
        if (!firebaseUser) {
          this.session.setCurrentUser(null);
          resolve();
          return;
        }
        getDoc(doc(store, 'users', firebaseUser.uid)).then((profile) => {
          const user = profile.exists() ? this.toProfile(firebaseUser, profile.data()) : null;
          this.session.setCurrentUser(user?.active === false ? null : user);
          resolve();
        }).catch((error: unknown) => {
          console.error('Unable to load the signed-in user profile.', error);
          this.session.setCurrentUser(null);
          resolve();
        });
      }, (error) => {
        console.error('Firebase Authentication state could not be restored.', error);
        resolve();
      });
    });
  }

  async waitUntilReady(): Promise<void> {
    this.initialize();
    await this.ready;
  }

  async register(data: { name: string; email: string; phone?: string; password: string }) {
    const name = data.name.trim();
    if (!name) throw new Error('Your name is required.');
    const auth = this.requireAuth();
    const store = this.requireFirestore();
    const credential = await createUserWithEmailAndPassword(auth, data.email.trim(), data.password);
    const user: User = {
      id: credential.user.uid,
      name,
      email: credential.user.email ?? data.email.trim().toLowerCase(),
      role: 'customer',
      createdAt: Date.now(),
      active: true
    };
    if (data.phone?.trim()) user.phone = data.phone.trim();
    await setDoc(doc(store, 'users', user.id), user);
    this.session.setCurrentUser(user);
    return user;
  }

  async login(email: string, password: string): Promise<User> {
    const credential = await signInWithEmailAndPassword(this.requireAuth(), email.trim(), password);
    const store = this.requireFirestore();
    const profile = await getDoc(doc(store, 'users', credential.user.uid));
    if (!profile.exists()) {
      await signOut(this.requireAuth());
      throw new Error('Your account profile is missing. Contact your administrator.');
    }
    const user = this.toProfile(credential.user, profile.data());
    if (user.active === false) {
      await signOut(this.requireAuth());
      throw new Error('This account has been disabled. Contact your administrator.');
    }
    this.session.setCurrentUser(user);
    return user;
  }

  async logout(): Promise<void> {
    const auth = this.firebase.auth();
    if (auth) await signOut(auth);
    this.session.clearSession();
  }

  async sendPasswordReset(email: string): Promise<void> {
    await sendPasswordResetEmail(this.requireAuth(), email.trim());
  }

  async changePassword(currentPassword: string, password: string): Promise<void> {
    const auth = this.requireAuth();
    const firebaseUser = auth.currentUser;
    if (!firebaseUser?.email) throw new Error('You must be signed in with an email account to change your password.');
    const credential = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
    await reauthenticateWithCredential(firebaseUser, credential);
    await updatePassword(firebaseUser, password);
  }

  async updateProfile(changes: Pick<User, 'name' | 'phone'>): Promise<void> {
    const user = this.session.currentUser();
    if (!user) throw new Error('You must be signed in to update your profile.');
    const name = changes.name.trim();
    if (!name) throw new Error('Your name is required.');
    const update: Record<string, string> = { name };
    if (changes.phone !== undefined) update['phone'] = changes.phone;
    await updateDoc(doc(this.requireFirestore(), 'users', user.id), update);
    this.session.setCurrentUser({ ...user, ...changes, name });
  }

  private toProfile(firebaseUser: FirebaseUser, data: Record<string, unknown>): User {
    return {
      id: firebaseUser.uid,
      name: typeof data['name'] === 'string' ? data['name'] : firebaseUser.displayName ?? '',
      email: firebaseUser.email ?? '',
      phone: typeof data['phone'] === 'string' ? data['phone'] : undefined,
      role: this.isRole(data['role']) ? data['role'] : 'customer',
      createdAt: typeof data['createdAt'] === 'number' ? data['createdAt'] : Date.now(),
      active: data['active'] !== false
    };
  }

  private isRole(role: unknown): role is User['role'] {
    return role === 'admin' || role === 'pharmacist' || role === 'cashier'
      || role === 'inventoryManager' || role === 'customer';
  }

  private requireAuth() {
    this.firebase.requireConfigured();
    const auth = this.firebase.auth();
    if (!auth) throw new Error('Firebase Authentication is unavailable.');
    return auth;
  }

  private requireFirestore() {
    this.firebase.requireConfigured();
    const store = this.firebase.firestore();
    if (!store) throw new Error('Cloud Firestore is unavailable.');
    return store;
  }
}
