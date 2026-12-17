import { Injectable, signal } from '@angular/core';
import type { User } from '../models/user.model';

@Injectable({ providedIn: 'root' })
export class SessionService {
  currentUser = signal<User | null>(null);
  private encryptionKey: CryptoKey | null = null;

  setCurrentUser(user: User | null) {
    this.currentUser.set(user);
  }

  setEncryptionKey(key: CryptoKey | null) {
    this.encryptionKey = key;
  }

  getEncryptionKey() {
    return this.encryptionKey;
  }

  clearSession() {
    this.setCurrentUser(null);
    this.setEncryptionKey(null);
  }
}
