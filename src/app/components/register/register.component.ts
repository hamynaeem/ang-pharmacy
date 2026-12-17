import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './register.component.html',
  styleUrl: './register.component.css'
})
export class RegisterComponent {
  form: any;

  constructor(private fb: FormBuilder, private auth: AuthService, private router: Router) {
    this.form = this.fb.group({
      name: ['', [Validators.required]],
      email: ['', [Validators.required, Validators.email]],
      phone: [''],
      password: ['', [Validators.required, Validators.minLength(6)]]
    });
  }

  async onSubmit() {
    if (this.form.invalid) return;
    try {
      const name = String(this.form.get('name')?.value || '');
      const email = String(this.form.get('email')?.value || '');
      const phone = String(this.form.get('phone')?.value || '');
      const password = String(this.form.get('password')?.value || '');
      await this.auth.register({ name, email, phone, password });
      this.router.navigateByUrl('/browse');
    } catch (err: any) {
      alert(err?.message || 'Registration failed');
    }
  }
}

