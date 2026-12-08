/* 프로젝트 파일 암호화 — 비밀번호 기반 AES-256-GCM (PBKDF2-SHA256 키 유도)
 * 저장 형식: { "enc": "AES-GCM/PBKDF2-SHA256", "iter": 200000, "salt": b64, "iv": b64, "data": b64 }
 * 비밀번호는 저장소에 올라가지 않으며, 잃어버리면 복구할 수 없다. */
window.AP = window.AP || {};

AP.Crypto = {
  ITER: 200000,
  _keys: new Map(),
  b64(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); },
  unb64(s) { const t = atob(s); const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; },

  async key(pass, salt, iter) {
    const id = pass + '|' + this.b64(salt) + '|' + iter;
    if (this._keys.has(id)) return this._keys.get(id);
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    this._keys.set(id, k);
    return k;
  },

  /* 같은 비밀번호로는 세션 동안 salt를 재사용해 키 유도 비용을 줄인다(파일마다 iv는 새로 생성) */
  _salt: null,
  async encrypt(obj, pass) {
    if (!this._salt) this._salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await this.key(pass, this._salt, this.ITER);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(obj)));
    return { enc: 'AES-GCM/PBKDF2-SHA256', iter: this.ITER, salt: this.b64(this._salt), iv: this.b64(iv), data: this.b64(ct) };
  },

  isEncrypted(o) { return !!(o && typeof o === 'object' && o.enc && o.data && o.iv && o.salt); },

  async decrypt(env, pass) {
    if (!pass) throw new Error('암호화된 프로젝트입니다. 설정에서 프로젝트 비밀번호를 입력하세요.');
    const k = await this.key(pass, this.unb64(env.salt), env.iter || this.ITER);
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: this.unb64(env.iv) }, k, this.unb64(env.data));
      return JSON.parse(new TextDecoder().decode(pt));
    } catch (e) {
      throw new Error('프로젝트 비밀번호가 올바르지 않습니다.');
    }
  },
};
