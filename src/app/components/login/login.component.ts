import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent {
  form: any;
  errorMessage = '';
  infoMessage = '';
  sendingReset = false;

  constructor(private fb: FormBuilder, private auth: AuthService, private router: Router) {
    this.form = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(6)]]
    });
  }

  async onSubmit() {
    if (this.form.invalid) return;
    this.errorMessage = '';
    this.infoMessage = '';
    try {
      const email = String(this.form.get('email')?.value || '');
      const password = String(this.form.get('password')?.value || '');
      const user = await this.auth.login(email, password);
      this.router.navigateByUrl(user.role === 'customer' ? '/browse' : '/admin');
    } catch (err: any) {
      this.errorMessage = err?.message || 'Login failed. Please try again.';
    }
  }

  async forgotPassword() {
    const email = String(this.form.get('email')?.value || '').trim();
    if (!email || this.form.get('email')?.invalid) {
      this.errorMessage = 'Enter a valid email address first.';
      return;
    }
    this.errorMessage = '';
    this.infoMessage = '';
    this.sendingReset = true;
    try {
      await this.auth.sendPasswordReset(email);
      this.infoMessage = 'Password reset instructions have been sent to your email.';
    } catch (err: any) {
      this.errorMessage = err?.message || 'Unable to send password reset email.';
    } finally {
      this.sendingReset = false;
    }
  }
}

