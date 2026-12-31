import type { AccountProfile, AuthSession } from '../../shared/account.js';
import {
  ACCOUNT_DISPLAY_NAME_MAX_LEN,
  ACCOUNT_PASSWORD_MIN_LEN,
  isSixDigitCode,
  validateDisplayName,
  validateEmail,
  validatePassword,
} from '../../shared/account.js';
import {
  createAccountEmblemCanvas,
  createProceduralCanvasElement,
  createWoodPanelTextureCanvas,
  drawSeaBackdrop,
} from '../proceduralAssets.js';
import {
  loginAccount,
  registerAccount,
  resendVerificationCode,
  verifyEmailCode,
} from '../auth/accountClient.js';
import { createProceduralIcon } from './proceduralIcons.js';

type AuthGateMode = 'login' | 'register' | 'verify';

export interface AuthGateCallbacks {
  onAuthenticated: (session: AuthSession, profile: AccountProfile, switched: boolean) => void | Promise<void>;
}

export class AuthGateUI {
  private root: HTMLDivElement;
  private backdropCanvas: HTMLCanvasElement;
  private card: HTMLDivElement;
  private titleEl!: HTMLHeadingElement;
  private subtitleEl!: HTMLDivElement;
  private errorEl!: HTMLDivElement;
  private infoEl!: HTMLDivElement;
  private emailInput!: HTMLInputElement;
  private passwordInput!: HTMLInputElement;
  private displayNameInput!: HTMLInputElement;
  private codeInput!: HTMLInputElement;
  private passwordField!: HTMLLabelElement;
  private displayNameField!: HTMLLabelElement;
  private codeField!: HTMLLabelElement;
  private submitBtn!: HTMLButtonElement;
  private resendBtn!: HTMLButtonElement;
  private switchBtn!: HTMLButtonElement;
  private mode: AuthGateMode = 'login';
  private pendingEmail = '';
  private busy = false;
  private resendCooldownTimer: number | null = null;
  private resendAvailableAt = 0;

  constructor(private readonly cb: AuthGateCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'auth-gate';
    this.root.className = 'auth-gate-overlay hidden';
    this.backdropCanvas = createProceduralCanvasElement(320, 180);
    this.backdropCanvas.className = 'auth-gate-backdrop';
    this.card = document.createElement('div');
    this.card.className = 'auth-gate-card';
    this.root.append(this.backdropCanvas, this.card);
    this.buildDom();
    document.body.appendChild(this.root);
    this.drawBackdrop();
    this.setMode('login');
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(mode: AuthGateMode = 'login', email = ''): void {
    this.root.classList.remove('hidden');
    if (email) {
      this.pendingEmail = email;
      this.emailInput.value = email;
    }
    this.setMode(mode);
    window.setTimeout(() => {
      if (this.mode === 'verify') this.codeInput.focus();
      else this.emailInput.focus();
    }, 30);
  }

  close(): void {
    this.root.classList.add('hidden');
  }

  private drawBackdrop(): void {
    const canvas = this.backdropCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawSeaBackdrop(ctx, canvas.width, canvas.height, 9133);
  }

  private buildDom(): void {
    const top = document.createElement('div');
    top.className = 'auth-gate-head';
    const panelTex = createWoodPanelTextureCanvas(256, 64, 4411);
    panelTex.className = 'auth-gate-wood';
    const emblem = createAccountEmblemCanvas(64, 7);
    emblem.className = 'auth-gate-emblem';
    const emblemWrap = document.createElement('div');
    emblemWrap.className = 'auth-gate-emblem-wrap';
    emblemWrap.appendChild(emblem);

    this.titleEl = document.createElement('h2');
    this.titleEl.className = 'auth-gate-title';
    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'auth-gate-sub';
    const headText = document.createElement('div');
    headText.className = 'auth-gate-head-text';
    headText.append(this.titleEl, this.subtitleEl);
    top.append(panelTex, emblemWrap, headText);

    const form = document.createElement('form');
    form.className = 'auth-gate-form';
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      void this.handleSubmit();
    });

    this.emailInput = this.makeInput('auth-email', 'email', '邮箱地址');
    this.emailInput.autocomplete = 'email';
    const emailField = this.makeField('邮箱', this.emailInput, 'mail');

    this.passwordInput = this.makeInput('auth-password', 'password', '请输入密码');
    this.passwordInput.autocomplete = 'current-password';
    this.passwordField = this.makeField('密码', this.passwordInput, 'key');
    const hint = document.createElement('div');
    hint.className = 'auth-gate-hint';
    hint.textContent = `密码至少 ${ACCOUNT_PASSWORD_MIN_LEN} 位，需同时包含字母与数字`;
    this.passwordField.appendChild(hint);

    this.displayNameInput = this.makeInput('auth-display-name', 'text', '幸存者昵称');
    this.displayNameInput.maxLength = ACCOUNT_DISPLAY_NAME_MAX_LEN;
    this.displayNameField = this.makeField('昵称', this.displayNameInput, 'user');

    this.codeInput = this.makeInput('auth-code', 'text', '6 位数字验证码');
    this.codeInput.inputMode = 'numeric';
    this.codeInput.maxLength = 6;
    this.codeInput.autocomplete = 'one-time-code';
    this.codeField = this.makeField('邮箱验证码', this.codeInput, 'shieldCheck');

    this.errorEl = document.createElement('div');
    this.errorEl.id = 'auth-error';
    this.errorEl.className = 'auth-gate-error hidden';
    this.infoEl = document.createElement('div');
    this.infoEl.id = 'auth-info';
    this.infoEl.className = 'auth-gate-info hidden';

    this.submitBtn = document.createElement('button');
    this.submitBtn.type = 'submit';
    this.submitBtn.id = 'auth-submit';
    this.submitBtn.className = 'ink-btn primary auth-gate-submit';
    this.submitBtn.textContent = '登录';

    this.resendBtn = document.createElement('button');
    this.resendBtn.type = 'button';
    this.resendBtn.id = 'auth-resend';
    this.resendBtn.className = 'ink-btn auth-gate-secondary';
    this.resendBtn.textContent = '重新发送验证码';
    this.resendBtn.addEventListener('click', () => void this.handleResend());

    const resendRow = document.createElement('div');
    resendRow.className = 'auth-gate-resend-row';
    resendRow.appendChild(this.resendBtn);
    this.resendBtn.dataset.row = 'resend';
    const resendRowWrap = resendRow;

    this.switchBtn = document.createElement('button');
    this.switchBtn.type = 'button';
    this.switchBtn.id = 'auth-switch';
    this.switchBtn.className = 'auth-gate-link';
    this.switchBtn.addEventListener('click', () => {
      if (this.mode === 'login') this.setMode('register');
      else this.setMode('login');
    });

    form.append(
      emailField,
      this.passwordField,
      this.displayNameField,
      this.codeField,
      this.errorEl,
      this.infoEl,
      this.submitBtn,
      resendRowWrap,
      this.switchBtn
    );

    this.card.append(top, form);
  }

  private makeInput(id: string, type: string, placeholder: string): HTMLInputElement {
    const input = document.createElement('input');
    input.id = id;
    input.type = type;
    input.className = 'ink-input auth-gate-input';
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    return input;
  }

  private makeField(
    labelText: string,
    input: HTMLInputElement,
    iconName: Parameters<typeof createProceduralIcon>[0]
  ): HTMLLabelElement {
    const label = document.createElement('label');
    label.className = 'auth-gate-field';
    label.htmlFor = input.id;
    const cap = document.createElement('span');
    cap.className = 'auth-gate-label';
    cap.append(createProceduralIcon(iconName, { size: 14 }), document.createTextNode(labelText));
    label.append(cap, input);
    return label;
  }

  private setError(message: string): void {
    if (!message) {
      this.errorEl.classList.add('hidden');
      this.errorEl.textContent = '';
      return;
    }
    this.errorEl.textContent = message;
    this.errorEl.classList.remove('hidden');
  }

  private setInfo(message: string): void {
    if (!message) {
      this.infoEl.classList.add('hidden');
      this.infoEl.textContent = '';
      return;
    }
    this.infoEl.textContent = message;
    this.infoEl.classList.remove('hidden');
  }

  private setMode(mode: AuthGateMode): void {
    this.mode = mode;
    this.setError('');
    this.setInfo('');
    if (mode === 'login') {
      this.titleEl.textContent = '账号登录';
      this.subtitleEl.textContent = '登录并完成邮箱绑定后，才能进入联机大厅与云存档';
      this.passwordField.classList.remove('hidden');
      this.displayNameField.classList.add('hidden');
      this.codeField.classList.add('hidden');
      this.resendBtn.parentElement?.classList.add('hidden');
      this.submitBtn.textContent = '登录';
      this.passwordInput.autocomplete = 'current-password';
      this.switchBtn.textContent = '没有账号？注册新账号';
      this.emailInput.disabled = false;
    } else if (mode === 'register') {
      this.titleEl.textContent = '注册账号';
      this.subtitleEl.textContent = '绑定邮箱并完成 6 位验证码校验，房间与进度将永久归属该账号';
      this.passwordField.classList.remove('hidden');
      this.displayNameField.classList.remove('hidden');
      this.codeField.classList.add('hidden');
      this.resendBtn.parentElement?.classList.add('hidden');
      this.submitBtn.textContent = '发送验证码';
      this.passwordInput.autocomplete = 'new-password';
      this.switchBtn.textContent = '已有账号？返回登录';
      this.emailInput.disabled = false;
    } else {
      this.titleEl.textContent = '验证邮箱';
      this.subtitleEl.textContent = `验证码已发送至 ${this.pendingEmail || this.emailInput.value}`;
      this.passwordField.classList.add('hidden');
      this.displayNameField.classList.add('hidden');
      this.codeField.classList.remove('hidden');
      this.resendBtn.parentElement?.classList.remove('hidden');
      this.submitBtn.textContent = '完成验证并进入';
      this.switchBtn.textContent = '返回登录';
      this.emailInput.disabled = true;
      this.startResendCooldown(60);
    }
    this.card.classList.toggle('mode-verify', mode === 'verify');
  }

  private startResendCooldown(seconds: number): void {
    if (this.resendCooldownTimer !== null) {
      window.clearInterval(this.resendCooldownTimer);
      this.resendCooldownTimer = null;
    }
    this.resendAvailableAt = Date.now() + seconds * 1000;
    const paint = () => {
      const remaining = Math.max(0, Math.ceil((this.resendAvailableAt - Date.now()) / 1000));
      if (remaining <= 0) {
        this.resendBtn.disabled = false;
        this.resendBtn.textContent = '重新发送验证码';
        if (this.resendCooldownTimer !== null) {
          window.clearInterval(this.resendCooldownTimer);
          this.resendCooldownTimer = null;
        }
        return;
      }
      this.resendBtn.disabled = true;
      this.resendBtn.textContent = `重新发送（${remaining}s）`;
    };
    paint();
    this.resendCooldownTimer = window.setInterval(paint, 500);
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    this.submitBtn.disabled = busy;
    this.resendBtn.disabled = busy || Date.now() < this.resendAvailableAt;
  }

  private async handleSubmit(): Promise<void> {
    if (this.busy) return;
    this.setError('');
    const email = this.emailInput.value.trim();
    const emailCheck = validateEmail(email);
    if (!emailCheck.ok) {
      this.setError(emailCheck.error);
      return;
    }

    if (this.mode === 'register') {
      const pwdCheck = validatePassword(this.passwordInput.value);
      if (!pwdCheck.ok) {
        this.setError(pwdCheck.error);
        return;
      }
      const nameCheck = validateDisplayName(this.displayNameInput.value);
      if (!nameCheck.ok) {
        this.setError(nameCheck.error);
        return;
      }
      this.setBusy(true);
      try {
        const result = await registerAccount({
          email,
          password: this.passwordInput.value,
          displayName: nameCheck.displayName,
        });
        if (!result.ok) {
          this.setError(result.error);
          return;
        }
        this.pendingEmail = result.email;
        this.emailInput.value = result.email;
        this.codeInput.value = '';
        this.setMode('verify');
        this.setInfo('验证码已发送，请查收邮箱并在 10 分钟内完成验证');
      } finally {
        this.setBusy(false);
      }
      return;
    }

    if (this.mode === 'verify') {
      const code = this.codeInput.value.trim();
      if (!isSixDigitCode(code)) {
        this.setError('请输入 6 位数字验证码');
        return;
      }
      this.setBusy(true);
      try {
        const result = await verifyEmailCode({ email: this.pendingEmail || email, code });
        if (!result.ok) {
          this.setError(
            typeof result.attemptsRemaining === 'number' && result.attemptsRemaining > 0
              ? `${result.error}（剩余 ${result.attemptsRemaining} 次尝试）`
              : result.error
          );
          return;
        }
        await this.cb.onAuthenticated(result.session, result.profile, false);
        this.close();
      } finally {
        this.setBusy(false);
      }
      return;
    }

    // login
    if (!this.passwordInput.value) {
      this.setError('请输入密码');
      return;
    }
    this.setBusy(true);
    try {
      const result = await loginAccount({ email, password: this.passwordInput.value });
      if (!result.ok) {
        if (result.code === 'EMAIL_NOT_VERIFIED') {
          this.pendingEmail = email;
          this.emailInput.value = email;
          this.codeInput.value = '';
          this.setMode('verify');
          this.setInfo(result.error);
          return;
        }
        this.setError(result.error);
        return;
      }
      await this.cb.onAuthenticated(result.session, result.profile, false);
      this.close();
    } finally {
      this.setBusy(false);
    }
  }

  private async handleResend(): Promise<void> {
    if (this.busy) return;
    const email = this.pendingEmail || this.emailInput.value.trim();
    if (!email) {
      this.setError('请先填写邮箱地址');
      return;
    }
    this.setBusy(true);
    this.setError('');
    try {
      const result = await resendVerificationCode(email);
      if (!result.ok) {
        this.setError(result.error);
        if (result.retryAfterMs) {
          this.startResendCooldown(Math.max(1, Math.ceil(result.retryAfterMs / 1000)));
        }
        return;
      }
      this.setInfo('验证码已重新发送，请查收邮箱');
      this.startResendCooldown(60);
    } finally {
      const cooldownActive = Date.now() < this.resendAvailableAt;
      this.busy = false;
      this.submitBtn.disabled = false;
      this.resendBtn.disabled = cooldownActive;
    }
  }
}

/** Minimal inline icon helper for other modules that need an icon + text label. */
export function createIconLabel(
  icon: Parameters<typeof createProceduralIcon>[0],
  label: string,
  size = 14
): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'proc-icon-label';
  span.append(createProceduralIcon(icon, { size }), document.createTextNode(label));
  return span;
}
