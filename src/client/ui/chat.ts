import { CHARACTER_COLORS } from '../../shared/constants';
import type { ChatMessage } from '../../shared/types';

export interface RoomChatCallbacks {
  onSend: (text: string) => void;
  onFocusChange?: (open: boolean) => void;
}

const MAX_VISIBLE_MESSAGES = 40;

/**
 * In-room multiplayer chat widget (Enter to open / send, Escape to cancel).
 * Sits cleanly above the bottom-left vitals panel in Don't Starve ink-box style.
 */
export class RoomChatUI {
  private wrap: HTMLDivElement;
  private listEl: HTMLDivElement;
  private inputRow: HTMLDivElement;
  private inputEl: HTMLInputElement;
  private hintDock: HTMLDivElement;
  private hintEl: HTMLDivElement;
  private cb: RoomChatCallbacks;
  private open = false;
  private fadeTimer: number | null = null;
  private seenIds = new Set<number>();

  constructor(cb: RoomChatCallbacks) {
    this.cb = cb;

    this.wrap = document.createElement('div');
    this.wrap.id = 'raft-room-chat';
    this.wrap.className = 'room-chat-wrap hidden';

    this.listEl = document.createElement('div');
    this.listEl.className = 'room-chat-list';

    this.inputRow = document.createElement('div');
    this.inputRow.className = 'room-chat-input-row hidden';

    this.inputEl = document.createElement('input');
    this.inputEl.type = 'text';
    this.inputEl.maxLength = 120;
    this.inputEl.placeholder = '输入房间消息或 /op 调试菜单，Enter 发送，Esc 取消...';
    this.inputEl.className = 'room-chat-input';

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'ink-btn room-chat-send';
    sendBtn.textContent = '发送';
    sendBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      this.submitAndClose();
    });

    this.inputRow.append(this.inputEl, sendBtn);

    this.wrap.append(this.listEl, this.inputRow);
    document.body.appendChild(this.wrap);

    // Hint lives in its own independent dock so it never overlaps the vitals panel.
    this.hintDock = document.createElement('div');
    this.hintDock.id = 'raft-room-chat-hint';
    this.hintDock.className = 'room-chat-hint-dock';
    this.hintEl = document.createElement('div');
    this.hintEl.className = 'room-chat-hint';
    this.hintEl.textContent = '按 Enter 键发送房间聊天消息';
    this.hintDock.appendChild(this.hintEl);
    document.body.appendChild(this.hintDock);

    this.inputEl.addEventListener('keydown', (e) => {
      // Respect Chinese/Japanese IME composition so pressing Enter to confirm candidates doesn't prematurely send!
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.submitAndClose();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeInput();
      }
    });

    this.inputEl.addEventListener('blur', () => {
      if (this.open) {
        this.closeInput();
      }
    });
  }

  setVisible(visible: boolean): void {
    this.wrap.classList.toggle('hidden', !visible);
    this.hintDock.classList.toggle('hidden', !visible);
    if (!visible && this.open) {
      this.closeInput();
    }
  }

  isOpen(): boolean {
    return this.open;
  }

  openInput(): void {
    if (this.open) return;
    this.open = true;
    this.wrap.classList.add('is-active');
    this.wrap.classList.remove('is-faded');
    this.inputRow.classList.remove('hidden');
    this.hintDock.classList.add('hidden');
    if (this.fadeTimer !== null) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.inputEl.focus();
    this.listEl.scrollTop = this.listEl.scrollHeight;
    this.cb.onFocusChange?.(true);
  }

  closeInput(): void {
    if (!this.open) return;
    this.open = false;
    this.inputEl.value = '';
    this.inputEl.blur();
    this.inputRow.classList.add('hidden');
    this.hintDock.classList.remove('hidden');
    this.wrap.classList.remove('is-active');
    this.scheduleFade();
    this.cb.onFocusChange?.(false);
  }

  private submitAndClose(): void {
    const txt = this.inputEl.value.trim();
    if (txt) {
      this.cb.onSend(txt);
    }
    this.closeInput();
  }

  setHistory(messages: ChatMessage[]): void {
    this.listEl.innerHTML = '';
    this.seenIds.clear();
    for (const m of messages) {
      this.addMessage(m);
    }
  }

  addMessage(msg: ChatMessage): void {
    if (this.seenIds.has(msg.id)) return;
    this.seenIds.add(msg.id);

    const row = document.createElement('div');
    row.className = `room-chat-msg${msg.system ? ' is-system' : ''}`;

    const time = new Date(msg.ts);
    const tsEl = document.createElement('span');
    tsEl.className = 'chat-ts';
    tsEl.textContent = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;

    const nameEl = document.createElement('span');
    nameEl.className = 'chat-name';
    if (!msg.system) {
      nameEl.style.color = CHARACTER_COLORS[msg.charIndex % CHARACTER_COLORS.length] || '#e6d39c';
      nameEl.textContent = `${msg.senderName}:`;
    } else {
      nameEl.textContent = `[${msg.senderName}]`;
    }

    const bodyEl = document.createElement('span');
    bodyEl.className = 'chat-text';
    bodyEl.textContent = msg.text;

    row.append(tsEl, nameEl, bodyEl);
    this.listEl.appendChild(row);

    while (this.listEl.children.length > MAX_VISIBLE_MESSAGES) {
      this.listEl.firstElementChild?.remove();
    }
    this.listEl.scrollTop = this.listEl.scrollHeight;

    this.wrap.classList.remove('is-faded');
    if (!this.open) {
      this.scheduleFade();
    }
  }

  private scheduleFade(): void {
    if (this.fadeTimer !== null) window.clearTimeout(this.fadeTimer);
    this.fadeTimer = window.setTimeout(() => {
      if (!this.open) {
        this.wrap.classList.add('is-faded');
      }
    }, 9000);
  }

  dispose(): void {
    if (this.fadeTimer !== null) window.clearTimeout(this.fadeTimer);
    this.wrap.remove();
    this.hintDock.remove();
  }
}
