import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivate, Router, UrlTree } from '@angular/router';
import { SessionService } from '../services/session.service';
import { AuthService } from '../services/auth.service';
import { FirebaseService } from '../services/firebase.service';
import type { User } from '../models/user.model';

@Injectable({ providedIn: 'root' })
export class AuthGuard implements CanActivate {
  constructor(
    private session: SessionService,
    private router: Router,
    private auth: AuthService,
    private firebase: FirebaseService
  ) {}

  async canActivate(route: ActivatedRouteSnapshot): Promise<boolean | UrlTree> {
    if (!this.firebase.configured) return this.router.parseUrl('/login');
    await this.auth.waitUntilReady();
    const user = this.session.currentUser();
    if (!user) return this.router.parseUrl('/login');
    const roles = route.data['roles'] as User['role'][] | undefined;
    if (roles && !roles.includes(user.role)) return this.router.parseUrl('/browse');
    return true;
  }
}
