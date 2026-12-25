/**
 * AuraSound Suno AI Studio Module
 * Pure Creations & Streamlined Suno API Key Integration
 * 
 * Features:
 * 1. Pure "Lagu Buatan Kita" persistent catalog (persisted on server data/suno-creations.json)
 * 2. Dedicated Suno API Key management (Kie.ai, GoAPI, Custom Server) - no browser cookie scraping
 * 3. Studio Generator workspace + Instant Recent Song Preview
 * 4. Paginated creations library with real-time search & song deletion
 * 5. High-fidelity audio playback via CloudFront progressive audio (.m4a) & DSP Equalizer
 */

class SunoStudio {
  constructor() {
    this.isGenerating = false;
    this.hasApiKey = false;
    this.accountInfo = null;

    // Sub-tab & Pagination State
    this.currentSubTab = 'create'; // 'create' | 'library'
    this.currentPage = 1;
    this.totalPages = 1;
    this.totalCreations = 0;
    this.hasMore = false;
    this.isLoadingLibrary = false;
    this.creations = [];
    this.librarySearchQuery = '';
    this._lastLibrarySyncAt = 0;

    setTimeout(() => {
      this.init();
    }, 300);
  }

  init() {
    this._statusCheckedThisSession = false;
    this._libraryLoadedThisSession = false;
    this.renderInitialLocalState();

    // Listen for automatic token capture from Electron
    if (window.electronAPI && window.electronAPI.onSunoTokenCaptured) {
      window.electronAPI.onSunoTokenCaptured(async (token) => {
        console.log('🎉 Suno token captured automatically by Electron!');
        await this.saveOfficialTokenFromAuto(token);
      });
    }

    if (window.electronAPI && window.electronAPI.onUpdateDownloaded) {
      window.electronAPI.onUpdateDownloaded((info) => {
        if (window.app && window.app.showToast) {
          window.app.showToast('🚀 Versi baru AuraSound telah diunduh! Buka ulang aplikasi untuk menerapkan update.', 'success');
        }
      });
    }

    // Auto-detect when account becomes connected from Chrome ONLY while online & Connect modal is open
    setInterval(() => {
      if (!navigator.onLine || this.hasApiKey || document.hidden) return;
      const tokenModalActive = document.getElementById('modal-token')?.classList.contains('active');
      if (tokenModalActive) {
        this.checkApiStatus();
      }
    }, 3000);
  }

  renderInitialLocalState() {
    const localKey = localStorage.getItem('aurasound_suno_key') || '';
    const localProvider = localStorage.getItem('aurasound_suno_provider') || (localKey.startsWith('eyJ') ? 'suno_official' : 'kie');
    const isOnline = navigator.onLine !== false;
    if (localKey && localKey.length > 10) {
      this.hasApiKey = true;
      this.updateConnectionUI({
        configured: true,
        is_auto: false,
        providerCode: localProvider,
        provider: localProvider === 'suno_official' ? 'Akun Suno Resmi' : 'Suno AI API',
        statusText: isOnline
          ? '🟢 Akun Suno tersimpan (cek sesi otomatis saat membuka tab Buat Lagu / Kelola Akun)'
          : '📡 Mode Offline — Akun Suno tetap tersimpan aman'
      });
    } else {
      this.hasApiKey = false;
      this.updateConnectionUI({
        configured: true,
        is_auto: true,
        provider: 'Suno AI Auto-Engine',
        statusText: isOnline
          ? '🟢 Suno AI Auto-Engine Siap'
          : '📡 Mode Offline — Lagu Suno yang sudah diunduh tetap bisa diputar'
      });
    }
  }

  getDeviceId() {
    let id = localStorage.getItem('aurasound_device_id');
    if (!id) {
      id = 'dev_' + Math.random().toString(36).substring(2, 10) + '_' + Date.now().toString(36);
      localStorage.setItem('aurasound_device_id', id);
    }
    return id;
  }

  getAuthHeaders() {
    let key = localStorage.getItem('aurasound_suno_key') || '';
    if ((!key || !this.isJwtFresh(key)) && window.AuraSoundAndroid && typeof window.AuraSoundAndroid.getSunoToken === 'function') {
      try {
        const nativeTok = (window.AuraSoundAndroid.getSunoToken() || '').trim();
        if (nativeTok && nativeTok.length > 20) {
          key = nativeTok;
          localStorage.setItem('aurasound_suno_key', nativeTok);
        }
      } catch (e) {}
    }
    let provider = localStorage.getItem('aurasound_suno_provider') || '';
    if (!provider) {
      provider = key.startsWith('eyJ') ? 'suno_official' : 'kie';
    } else if (key.startsWith('eyJ') && provider !== 'custom') {
      provider = 'suno_official';
    }
    const headers = { 
      'Content-Type': 'application/json',
      'X-Device-Id': this.getDeviceId()
    };
    if (key) {
      headers['X-Suno-Api-Key'] = key;
      headers['X-Suno-Provider'] = provider;
    }
    return headers;
  }

  getActiveProvider() {
    const key = localStorage.getItem('aurasound_suno_key') || '';
    const stored = localStorage.getItem('aurasound_suno_provider') || '';
    if (key.startsWith('eyJ') && stored !== 'custom') return 'suno_official';
    if (stored) return stored;
    if (this.accountInfo && this.accountInfo.providerCode && this.accountInfo.providerCode !== 'auto') {
      return this.accountInfo.providerCode;
    }
    return 'suno_official';
  }

  async checkApiStatus() {
    const localKey = localStorage.getItem('aurasound_suno_key') || '';
    const localProvider = localStorage.getItem('aurasound_suno_provider') || 'suno_official';

    // NEVER call /api/suno/account or clear tokens while offline!
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (localKey && localKey.length > 10) {
        this.hasApiKey = true;
        this.updateConnectionUI({
          configured: true,
          is_auto: false,
          providerCode: localProvider,
          provider: localProvider === 'suno_official' ? 'Akun Suno Resmi' : 'Suno AI API',
          statusText: '📡 Mode Offline — Akun Suno tetap tersimpan aman (tidak logout)'
        });
      }
      return;
    }

    try {
      const res = await fetch('/api/suno/account', {
        headers: this.getAuthHeaders()
      });
      const data = await res.json();
      if (data.freshToken) {
        localStorage.setItem('aurasound_suno_key', data.freshToken);
        localStorage.setItem('aurasound_suno_provider', 'suno_official');
      } else if (data.is_expired && navigator.onLine) {
        localStorage.removeItem('aurasound_suno_key');
      }
      this._statusCheckedThisSession = true;
      this.hasApiKey = Boolean(data.configured && !data.is_auto);
      this.accountInfo = data;
      this.updateConnectionUI(data);

      // Pre-fill modal fields
      const apiKeyInput = document.getElementById('input-suno-api-key');
      if (apiKeyInput) {
        apiKeyInput.value = localStorage.getItem('aurasound_suno_key') || localKey;
      }
      const providerSel = document.getElementById('input-suno-provider');
      if (providerSel) providerSel.value = localProvider || data.providerCode || 'kie';
      this.onProviderChange(providerSel ? providerSel.value : 'kie');
    } catch (err) {
      console.warn('Check API status error:', err);
      if (localKey && localKey.length > 10) {
        this.hasApiKey = true;
        this.updateConnectionUI({
          configured: true,
          is_auto: false,
          providerCode: localProvider,
          provider: localProvider === 'suno_official' ? 'Akun Suno Resmi' : 'Suno AI API',
          statusText: '📡 Tidak bisa menjangkau server — Akun Suno tetap tersimpan'
        });
      } else {
        this.updateConnectionUI({
          configured: true,
          is_auto: true,
          provider: 'Suno AI Auto-Engine',
          statusText: '🟢 Suno AI Auto-Engine Aktif • Siap Membuat Lagu'
        });
      }
    }
  }

  openSettingsModal() {
    const modal = document.getElementById('modal-token');
    if (modal) {
      modal.classList.add('active');
      const localKey = localStorage.getItem('aurasound_suno_key') || '';
      const localProvider = localStorage.getItem('aurasound_suno_provider') || 'suno_official';
      const keyInput = document.getElementById('input-suno-api-key');
      const providerSel = document.getElementById('input-suno-provider');
      if (keyInput && !keyInput.value) keyInput.value = localKey || '';
      if (providerSel) providerSel.value = localProvider === 'suno_official' ? 'kie' : localProvider;
      if (navigator.onLine) {
        this.checkApiStatus();
      }
      if (this.hasApiKey && !window.AuraSoundAndroid && navigator.onLine) {
        this.loadPairCode();
      }
    }
  }

  updateConnectionUI(info) {
    const card = document.getElementById('suno-account-card');
    const userNameEl = document.getElementById('suno-user-name');
    const creditsPill = document.getElementById('suno-credits-pill');
    const statusTextEl = document.getElementById('suno-connection-status-text');
    const connectBtn = document.getElementById('btn-suno-connect');
    const connectBtnText = document.getElementById('btn-suno-connect-text');
    const disconnectBtn = document.getElementById('btn-suno-disconnect');
    const dot = card ? card.querySelector('.status-dot') : null;
    const formEngineLabel = document.getElementById('suno-engine-label');
    const formEngineSublabel = document.getElementById('suno-engine-sublabel');

    if (!card) return;

    const isConnected = Boolean(info && info.configured && !info.is_auto);
    const isAuto = Boolean(info && info.is_auto);
    const isOfficial = info && info.providerCode === 'suno_official';
    const isLowCredit = info && info.remaining_credits !== undefined && info.remaining_credits < 10;

    if (isConnected) {
      card.classList.add('connected');
      card.classList.remove('disconnected');
      card.classList.add('has-disconnect');
      if (dot) dot.className = isLowCredit ? 'status-dot warning' : 'status-dot active';

      if (userNameEl) {
        userNameEl.textContent = isOfficial ? 'Suno AI (Akun Resmi Suno.com)' : (info.provider || 'Suno AI Studio');
      }
      if (creditsPill) {
        creditsPill.textContent = `${info.credits || '50 Kredit'}`;
        creditsPill.style.display = 'inline-flex';
        if (isLowCredit) {
          creditsPill.style.background = 'rgba(239, 68, 68, 0.2)';
          creditsPill.style.color = '#f87171';
        } else {
          creditsPill.style.background = 'rgba(16, 185, 129, 0.15)';
          creditsPill.style.color = '#34d399';
        }
      }
      if (statusTextEl) {
        statusTextEl.textContent = info.statusText || (isOfficial
          ? 'Akun Suno.com Resmi Terhubung • Siap membuat lagu'
          : 'Engine Terhubung • Siap membuat lagu');
      }
      if (connectBtn) {
        connectBtn.style.display = 'inline-flex';
        if (connectBtnText) connectBtnText.textContent = 'Ganti / Kelola Akun';
      }
      if (disconnectBtn) {
        disconnectBtn.style.display = 'inline-flex';
      }
      const accountLabel = info.userHandle || info.accountName || (isOfficial ? 'Akun Resmi' : 'Suno AI');
      if (formEngineLabel) formEngineLabel.textContent = isOfficial ? `Suno AI Official Engine (${accountLabel})` : 'Suno AI Music Engine';
      if (formEngineSublabel) formEngineSublabel.textContent = isOfficial ? `Generasi lagu AI resmi Suno • ${info.credits || '50 kredit'} aktif` : 'Generasi audio AI resmi • Sesuai prompt & lirik Anda';
    } else if (isAuto) {
      card.classList.add('connected');
      card.classList.remove('disconnected', 'has-disconnect');
      if (dot) dot.className = 'status-dot active';

      if (userNameEl) {
        userNameEl.textContent = 'Suno AI Music Studio';
      }
      if (creditsPill) {
        creditsPill.textContent = info.credits || '5 Lagu / Hari';
        creditsPill.style.display = 'inline-flex';
        creditsPill.style.background = 'rgba(16, 185, 129, 0.15)';
        creditsPill.style.color = '#34d399';
      }
      if (statusTextEl) {
        statusTextEl.textContent = info.statusText || 'Suno AI Engine Aktif • Siap membuat lagu';
      }
      if (connectBtn) {
        connectBtn.style.display = 'inline-flex';
        if (connectBtnText) connectBtnText.textContent = 'Hubungkan Akun Suno (50 Kredit)';
      }
      if (disconnectBtn) {
        disconnectBtn.style.display = 'none';
      }
    } else {
      card.classList.remove('connected', 'has-disconnect');
      card.classList.add('disconnected');
      if (dot) dot.className = 'status-dot offline';

      if (userNameEl) {
        userNameEl.textContent = 'Suno AI Music Studio';
      }
      if (creditsPill) {
        creditsPill.textContent = 'Belum Terhubung';
        creditsPill.style.display = 'inline-flex';
        creditsPill.style.background = 'rgba(234, 179, 8, 0.15)';
        creditsPill.style.color = '#fde047';
      }
      if (statusTextEl) {
        statusTextEl.textContent = 'Klik tombol di samping untuk login akun Suno (Gratis 50 kredit setiap hari)';
      }
      if (connectBtn) {
        connectBtn.style.display = 'inline-flex';
        if (connectBtnText) connectBtnText.textContent = 'Hubungkan Akun Suno (1-Klik)';
      }
      if (disconnectBtn) {
        disconnectBtn.style.display = 'none';
      }
    }
  }

  onProviderChange(val) {
    const group = document.getElementById('group-custom-api-url');
    if (group) {
      group.style.display = val === 'custom' ? 'block' : 'none';
    }
  }

  switchModalMode(mode) {
    const tabOfficial = document.getElementById('btn-tab-suno-official');
    const tabApi = document.getElementById('btn-tab-suno-api');
    const secOfficial = document.getElementById('section-suno-official');
    const secApi = document.getElementById('section-suno-api');

    if (mode === 'official') {
      if (tabOfficial) tabOfficial.classList.add('active');
      if (tabApi) tabApi.classList.remove('active');
      if (secOfficial) secOfficial.style.display = 'block';
      if (secApi) secApi.style.display = 'none';
    } else {
      if (tabOfficial) tabOfficial.classList.remove('active');
      if (tabApi) tabApi.classList.add('active');
      if (secOfficial) secOfficial.style.display = 'none';
      if (secApi) secApi.style.display = 'block';
    }
  }

  openSunoPopup() {
    window.open('https://suno.com', 'SunoLoginPopup', 'width=880,height=720,status=no,toolbar=no,menubar=no');
    if (window.app && window.app.showToast) {
      window.app.showToast('Jendela Suno.com dibuka. Silakan login ke akun Anda!', 'info');
    }
  }

  copyClerkScript() {
    const origin = window.location.origin || 'http://localhost:3000';
    const code = "(async()=>{try{const t=await window.Clerk.session.getToken();await navigator.clipboard.writeText(t);try{const r=await fetch('" + origin + "/api/suno/connect-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:t})});const d=await r.json();if(d.success){alert('🎉 '+d.message);return;}}catch(e){}alert('✅ Token Suno berhasil disalin ke clipboard! Buka AuraSound lalu tempel di kotak input dan klik Sambungkan.');}catch(err){alert('Gagal mengambil token: '+err.message);}})();";
    navigator.clipboard.writeText(code).then(() => {
      if (window.app && window.app.showToast) {
        window.app.showToast('Perintah otomatis disalin! Buka F12 -> Console di tab Suno.com Chrome Anda, tempel (Ctrl+V) & tekan Enter!', 'success');
      }
    }).catch(() => {
      prompt('Salin perintah ini dan jalankan di Console (F12) tab Suno.com:', code);
    });
  }

  async connectOfficialTokenDirect(customToken = null) {
    const input = document.getElementById('input-suno-official-token');
    const token = (customToken || input?.value || '').trim();

    if (!token || token.length < 20) {
      if (window.app && window.app.showToast) {
        window.app.showToast('Masukkan Token atau Cookie Suno yang valid!', 'error');
      }
      return;
    }

    try {
      const res = await fetch('/api/suno/connect-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      });
      const data = await res.json();
      if (data.success) {
        localStorage.setItem('aurasound_suno_key', token);
        localStorage.setItem('aurasound_suno_provider', 'suno_official');
        if (window.app && window.app.showToast) {
          window.app.showToast(data.message || 'Akun Suno berhasil terhubung! 🎉', 'success');
        }
        const modal = document.getElementById('modal-token');
        if (modal) modal.classList.remove('active');
        if (input) input.value = '';
        await this.checkApiStatus();
        await this.fetchCreations(1, true);
      } else {
        throw new Error(data.error || 'Gagal menghubungkan token');
      }
    } catch (err) {
      if (window.app && window.app.showToast) {
        window.app.showToast('Error: ' + err.message, 'error');
      }
    }
  }

  async startAutoLoginFlow() {
    // If running on Android APK
    if (window.AuraSoundAndroid) {
      if (typeof window.AuraSoundAndroid.openSunoLogin === 'function') {
        if (window.app && window.app.showToast) {
          window.app.showToast('Membuka login resmi Suno.com...', 'info');
        }
        window.AuraSoundAndroid.openSunoLogin();
        return;
      } else {
        if (typeof window.openAppUpdateModal === 'function') {
          window.openAppUpdateModal();
          return;
        }
      }
    }

    this.openSettingsModal();
    const btn = document.getElementById('btn-start-auto-login');
    const btnExt = document.getElementById('btn-start-external-login');
    const loadingBox = document.getElementById('auto-login-loading');
    const statusText = document.getElementById('auto-login-status-text');

    if (btn) btn.disabled = true;
    if (btnExt) btnExt.disabled = true;
    if (loadingBox) loadingBox.style.display = 'block';
    if (statusText) statusText.textContent = 'Membuka jendela login resmi Suno...';

    try {
      if (window.electronAPI && window.electronAPI.openSunoLogin) {
        await window.electronAPI.openSunoLogin();
      } else {
        const res = await fetch('/api/suno/login-auto', { method: 'POST' });
        const data = await res.json();
        if (!data.success) throw new Error(data.error || 'Gagal membuka browser');
      }

      if (statusText) statusText.textContent = 'Jendela Suno terbuka! Silakan klik Sign In / Continue with Google...';
      if (window.app && window.app.showToast) {
        window.app.showToast('Jendela Google Chrome terbuka! Silakan login dengan akun Google Anda.', 'info');
      }
      this.pollAutoLogin();
    } catch (err) {
      if (btn) btn.disabled = false;
      if (btnExt) btnExt.disabled = false;
      if (loadingBox) loadingBox.style.display = 'none';
      if (window.app && window.app.showToast) {
        window.app.showToast(`Gagal: ${err.message}`, 'error');
      }
    }
  }

  async loadPairCode() {
    try {
      const res = await fetch('/api/suno/pair-code', {
        headers: this.getAuthHeaders()
      });
      const data = await res.json();
      if (data.success && data.code) {
        const display = document.getElementById('suno-pair-code-display');
        const box = document.getElementById('box-laptop-pair-display');
        if (display) display.textContent = data.code.slice(0, 3) + ' ' + data.code.slice(3);
        if (box) box.style.display = 'block';
      }
    } catch (e) {}
  }

  async claimPairCode() {
    const input = document.getElementById('input-suno-pair-code');
    const code = (input ? input.value : '').replace(/[\s-]/g, '').trim();
    if (!code || code.length !== 6) {
      if (window.app && window.app.showToast) {
        window.app.showToast('Masukkan 6-digit kode sambung dari laptop Anda.', 'warning');
      }
      return;
    }
    try {
      if (window.app && window.app.showToast) {
        window.app.showToast('Menyambungkan akun Suno...', 'info');
      }
      const res = await fetch('/api/suno/pair-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      const data = await res.json();
      if (data.success && data.token) {
        if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.saveSunoToken === 'function') {
          window.AuraSoundAndroid.saveSunoToken(data.token);
        }
        await this.saveOfficialTokenFromAuto(data.token);
        if (input) input.value = '';
      } else {
        throw new Error(data.error || 'Kode salah atau sudah kedaluwarsa');
      }
    } catch (err) {
      if (window.app && window.app.showToast) {
        window.app.showToast(`Gagal: ${err.message}`, 'error');
      }
    }
  }

  async startExternalBrowserLogin() {
    return this.startAutoLoginFlow();
  }

  pollAutoLogin() {
    if (this.autoLoginPoller) clearInterval(this.autoLoginPoller);

    const btn = document.getElementById('btn-start-auto-login');
    const loadingBox = document.getElementById('auto-login-loading');
    const statusText = document.getElementById('auto-login-status-text');

    this.autoLoginPoller = setInterval(async () => {
      try {
        const res = await fetch('/api/suno/login-status');
        const data = await res.json();

        if (data.status === 'success' && data.token) {
          clearInterval(this.autoLoginPoller);
          this.autoLoginPoller = null;

          if (statusText) statusText.textContent = '🎉 Login berhasil! Menyimpan koneksi akun...';
          await this.saveOfficialTokenFromAuto(data.token);
        } else if (data.status === 'failed') {
          clearInterval(this.autoLoginPoller);
          this.autoLoginPoller = null;
          if (btn) btn.disabled = false;
          if (loadingBox) loadingBox.style.display = 'none';
          if (window.app && window.app.showToast) {
            window.app.showToast(data.message || 'Login dibatalkan atau ditutup.', 'info');
          }
        }
      } catch (e) {}
    }, 1500);
  }

  async cancelAutoLogin() {
    if (this.autoLoginPoller) {
      clearInterval(this.autoLoginPoller);
      this.autoLoginPoller = null;
    }
    const btn = document.getElementById('btn-start-auto-login');
    const loadingBox = document.getElementById('auto-login-loading');
    if (btn) btn.disabled = false;
    if (loadingBox) loadingBox.style.display = 'none';

    try {
      await fetch('/api/suno/login-cancel', { method: 'POST' });
    } catch (e) {}
  }

  async saveOfficialTokenFromAuto(token) {
    try {
      if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.saveSunoToken === 'function') {
        window.AuraSoundAndroid.saveSunoToken(token);
      }
      const res = await fetch('/api/suno/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suno_api_key: token,
          suno_provider: 'suno_official'
        })
      });
      const data = await res.json();

      if (data.success && data.connected) {
        localStorage.setItem('aurasound_suno_key', token);
        localStorage.setItem('aurasound_suno_provider', 'suno_official');

        if (window.app && window.app.showToast) {
          window.app.showToast('🎉 Akun Suno Resmi Anda berhasil terhubung! Selamat berkreasi!', 'success');
        }
        document.getElementById('modal-token')?.classList.remove('active');
        await this.checkApiStatus();
      }
    } catch (e) {
      console.error('Auto login save error:', e);
    } finally {
      const btn = document.getElementById('btn-start-auto-login');
      const loadingBox = document.getElementById('auto-login-loading');
      if (btn) btn.disabled = false;
      if (loadingBox) loadingBox.style.display = 'none';
    }
  }

  async saveOfficialToken() {
    const tokenInput = document.getElementById('input-suno-official-token');
    let token = tokenInput ? tokenInput.value.trim() : '';
    token = token.replace(/^["']|["']$/g, '').trim();
    const statusEl = document.getElementById('modal-suno-status');
    const btn = document.getElementById('btn-connect-official');

    if (!token || token.length < 20) {
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.style.background = 'rgba(239, 68, 68, 0.15)';
        statusEl.style.color = '#f87171';
        statusEl.textContent = '❌ Masukkan token sesi akun Suno Anda terlebih dahulu.';
      }
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Memverifikasi Akun Suno...';
    }

    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.style.background = 'rgba(99, 102, 241, 0.15)';
      statusEl.style.color = '#818cf8';
      statusEl.textContent = 'Menghubungkan ke akun resmi Suno.com...';
    }

    try {
      const res = await fetch('/api/suno/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suno_api_key: token,
          suno_provider: 'suno_official'
        })
      });
      const data = await res.json();

      if (data.success && data.connected) {
        localStorage.setItem('aurasound_suno_key', token);
        localStorage.setItem('aurasound_suno_provider', 'suno_official');

        if (window.app && window.app.showToast) {
          window.app.showToast('Akun resmi Suno.com Anda berhasil terhubung! 🎉', 'success');
        }
        document.getElementById('modal-token')?.classList.remove('active');
        await this.checkApiStatus();
      } else {
        throw new Error(data.error || 'Gagal memverifikasi akun Suno.');
      }
    } catch (e) {
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.style.background = 'rgba(239, 68, 68, 0.15)';
        statusEl.style.color = '#f87171';
        statusEl.textContent = `❌ ${e.message}`;
      }
      if (window.app && window.app.showToast) {
        window.app.showToast(e.message, 'error');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🔗 Hubungkan Akun Suno Saya';
      }
    }
  }

  async saveApiKey() {
    const keyInput = document.getElementById('input-suno-api-key');
    const providerSelect = document.getElementById('input-suno-provider');
    const customUrlInput = document.getElementById('input-suno-custom-url');
    const statusEl = document.getElementById('modal-suno-status');
    const btn = document.getElementById('btn-save-suno-token');

    let key = keyInput ? keyInput.value.trim() : '';
    const sessMatch = key.match(/__session=([^;]+)/);
    if (sessMatch) key = sessMatch[1].trim();
    key = key.replace(/^["']|["']$/g, '').trim();

    const isOfficial = key.startsWith('eyJ') || key.length > 80;
    const provider = isOfficial ? 'suno_official' : (providerSelect ? providerSelect.value : 'suno_official');
    const customUrl = customUrlInput ? customUrlInput.value.trim() : '';

    if (!key) {
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.style.background = 'rgba(239, 68, 68, 0.15)';
        statusEl.style.color = '#f87171';
        statusEl.textContent = '❌ Masukkan API Key terlebih dahulu.';
      }
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Memverifikasi API Key...';
    }

    try {
      const res = await fetch('/api/suno/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suno_api_key: key,
          suno_provider: provider,
          suno_custom_url: customUrl
        })
      });
      const data = await res.json();
      if (data.success) {
        localStorage.setItem('aurasound_suno_key', key);
        localStorage.setItem('aurasound_suno_provider', provider);
        if (window.app && window.app.showToast) {
          window.app.showToast('API Key berhasil disimpan dan aktif!', 'success');
        }
        document.getElementById('modal-token')?.classList.remove('active');
        await this.checkApiStatus();
      } else {
        throw new Error(data.error || 'Gagal memverifikasi API Key');
      }
    } catch (e) {
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.style.background = 'rgba(239, 68, 68, 0.15)';
        statusEl.style.color = '#f87171';
        statusEl.textContent = `❌ ${e.message}`;
      }
      if (window.app && window.app.showToast) {
        window.app.showToast(e.message, 'error');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Simpan & Aktifkan API Key';
      }
    }
  }

  /**
   * Switch between Studio Generator and User Creations Library
   */
  switchSubTab(tabName) {
    if (tabName !== 'create' && tabName !== 'library') return;
    this.currentSubTab = tabName;

    const btnCreate = document.getElementById('btn-subtab-create');
    const btnLibrary = document.getElementById('btn-subtab-library');
    const subviewCreate = document.getElementById('suno-subview-create');
    const subviewLibrary = document.getElementById('suno-subview-library');

    if (btnCreate) btnCreate.classList.toggle('active', tabName === 'create');
    if (btnLibrary) btnLibrary.classList.toggle('active', tabName === 'library');

    if (subviewCreate) {
      subviewCreate.style.display = tabName === 'create' ? 'block' : 'none';
      if (tabName === 'create') subviewCreate.classList.add('active');
      else subviewCreate.classList.remove('active');
    }

    if (subviewLibrary) {
      subviewLibrary.style.display = tabName === 'library' ? 'block' : 'none';
      if (tabName === 'library') subviewLibrary.classList.add('active');
      else subviewLibrary.classList.remove('active');
    }

    if (tabName === 'library') {
      // Listening to Library never triggers token refresh or wakes Suno warm engine!
      if (window.electronAPI && typeof window.electronAPI.notifySunoStudioInactive === 'function') {
        window.electronAPI.notifySunoStudioInactive();
      }
      if (!navigator.onLine) {
        const offlineSuno = (window.offlineStorage ? window.offlineStorage.getTracks() : []).filter(t => t && t.type === 'suno');
        if (offlineSuno.length > 0) {
          this.creations = offlineSuno;
          this.totalCreations = offlineSuno.length;
          this.renderHistory();
        } else {
          this.renderEmptyCreations('Mode Offline — Belum ada lagu Suno yang diunduh untuk diputar offline.');
        }
      } else if (!this._libraryLoadedThisSession || !this.creations || this.creations.length === 0) {
        this._libraryLoadedThisSession = true;
        this.fetchCreations(this.currentPage, false, false);
      } else {
        this.renderHistory();
      }
    } else if (tabName === 'create') {
      this.renderRecentPreview();
      if (navigator.onLine) {
        if (window.electronAPI && typeof window.electronAPI.notifySunoStudioActive === 'function') {
          window.electronAPI.notifySunoStudioActive();
        }
        if (!this._statusCheckedThisSession) {
          this.checkApiStatus();
        }
      }
    }
  }

  /**
   * Fetch user creations from server with pagination & search
   */
  async fetchCreations(page = 1, showToast = false, forceSync = false) {
    if (this.isLoadingLibrary) {
      this._pendingFetch = {
        page,
        showToast: Boolean(showToast || this._pendingFetch?.showToast),
        forceSync: Boolean(forceSync || this._pendingFetch?.forceSync)
      };
      return this._activeFetchPromise;
    }
    this.isLoadingLibrary = true;
    this.currentPage = page;

    const listContainer = document.getElementById('suno-library-list');
    const pageIndicator = document.getElementById('suno-current-page');
    const prevBtn = document.getElementById('btn-suno-prev-page');
    const nextBtn = document.getElementById('btn-suno-next-page');
    const countBadge = document.getElementById('suno-library-count-badge');
    const syncBtn = document.getElementById('btn-suno-sync-feed');
    const syncIcon = syncBtn?.querySelector('.sync-spin-icon');
    if (syncIcon) syncIcon.style.animation = 'spin 1s linear infinite';

    if (pageIndicator) pageIndicator.textContent = page;
    if (prevBtn) prevBtn.disabled = page <= 1;

    this._activeFetchPromise = (async () => {
      try {
        const q = encodeURIComponent(this.librarySearchQuery || '');
        const syncParam = forceSync ? '&sync=1' : '';
        const res = await fetch(`/api/suno/creations?page=${page}&pageSize=12&q=${q}${syncParam}`, {
          headers: this.getAuthHeaders()
        });
        const data = await res.json();

        if (data.success && Array.isArray(data.clips)) {
          if (forceSync) {
            this._lastLibrarySyncAt = Date.now();
          }
          const deletedIds = this.getDeletedIdsSet();
          const cleanServerClips = data.clips.filter(c => c && !deletedIds.has(String(c.id)) && !this.isPreviewTrack(c));
          const stored = localStorage.getItem('aurasound_local_creations');
          let localList = stored ? JSON.parse(stored) : [];
          localList = Array.isArray(localList) ? localList.filter(c => c && !deletedIds.has(String(c.id)) && !this.isPreviewTrack(c)) : [];
          if (page === 1 && !this.librarySearchQuery && localList.length > 0) {
            const map = new Map();
            cleanServerClips.forEach(c => map.set(c.id, c));
            localList.forEach(c => { if (!map.has(c.id)) map.set(c.id, c); });
            this.creations = Array.from(map.values()).sort((a, b) => {
              const tA = a && a.rawCreatedAt ? new Date(a.rawCreatedAt).getTime() : 0;
              const tB = b && b.rawCreatedAt ? new Date(b.rawCreatedAt).getTime() : 0;
              const timeA = Number.isFinite(tA) ? tA : 0;
              const timeB = Number.isFinite(tB) ? tB : 0;
              if (timeA !== timeB) return timeB - timeA;
              return 0;
            });
          } else {
            this.creations = cleanServerClips;
          }
          this.saveLocalCreationsBackup(this.creations);
          this.totalPages = data.totalPages || 1;
          const clientFilteredCount = Math.max(0, data.clips.length - cleanServerClips.length);
          const adjustedServerTotal = Math.max(0, (data.totalCount || 0) - clientFilteredCount);
          this.totalCreations = Math.max(adjustedServerTotal, this.creations.length);
          this.hasMore = Boolean(data.hasMore);

          if (nextBtn) nextBtn.disabled = !this.hasMore;
          if (countBadge) countBadge.textContent = `${this.totalCreations}`;

          this.renderCreations();
          this.renderRecentPreview();

          if (showToast && window.app && window.app.showToast) {
            const isEn = (window.app?.userProfile?.lang === 'en');
            window.app.showToast(isEn ? `Live Suno library synchronized (${this.totalCreations} songs)` : `Koleksi Suno tersinkronisasi (${this.totalCreations} lagu asli akun Anda)`, 'success');
          }
        } else {
          this.renderEmptyCreations('Belum ada lagu yang dibuat.');
        }
      } catch (err) {
        console.warn('Error fetching creations:', err);
        this.renderEmptyCreations('Gagal memuat lagu buatan Anda.');
      } finally {
        this.isLoadingLibrary = false;
        if (syncIcon) syncIcon.style.animation = '';
        if (this._pendingFetch) {
          const next = this._pendingFetch;
          this._pendingFetch = null;
          await this.fetchCreations(next.page, next.showToast, next.forceSync);
        }
      }
    })();

    return this._activeFetchPromise;
  }

  async syncFromSunoAccount() {
    const isEn = (window.app?.userProfile?.lang === 'en');
    if (!navigator.onLine) {
      if (window.app && window.app.showToast) {
        window.app.showToast(isEn ? 'Offline mode — connect to internet to sync Suno account.' : 'Sedang Offline — sambungkan internet untuk sinkronkan akun Suno.', 'warning');
      }
      return;
    }
    if (window.app && window.app.showToast) {
      window.app.showToast(isEn ? '🔄 Syncing songs directly from your official Suno account...' : '🔄 Menyinkronkan lagu langsung dari akun Suno asli Anda...', 'info');
    }
    await this.checkApiStatus();
    await this.fetchCreations(1, true, true);
  }

  changePage(delta) {
    const targetPage = this.currentPage + delta;
    if (targetPage >= 1 && targetPage <= this.totalPages && !this.isLoadingLibrary) {
      this.fetchCreations(targetPage, true);
    }
  }

  filterLibrary(query) {
    this.librarySearchQuery = (query || '').toLowerCase().trim();
    this.currentPage = 1;
    this.fetchCreations(1, false);
  }

  renderCreations() {
    const container = document.getElementById('suno-library-list');
    if (!container) return;

    const visibleCreations = (this.creations || []).filter(t => t && !this.isPreviewTrack(t));
    if (visibleCreations.length === 0) {
      this.renderEmptyCreations();
      return;
    }

    container.innerHTML = visibleCreations.map((track, idx) => {
      const audioUrl = track.audio_url || `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${track.id}.m4a`;
      const thumb = track.thumbnail || (track.id ? `https://cdn2.suno.ai/image_${track.id}.jpeg` : '/icons/icon.svg');
      const safeTitle = this.escapeHtml(track.title || 'Lagu Baru');
      const rawTags = (track.tags || 'AI Music').trim();
      
      // Clean up tags to avoid 100-word prompt paragraph stretching
      let cleanTags = rawTags;
      const tagList = rawTags.split(/[,;•\n\.]+/).map(s => s.trim()).filter(s => s.length > 0 && s.length < 32);
      if (tagList.length > 0) {
        cleanTags = tagList.slice(0, 2).join(' • ');
      } else if (cleanTags.length > 36) {
        cleanTags = cleanTags.substring(0, 34) + '...';
      }
      const isEn = (window.app?.userProfile?.lang === 'en');
      const safeTags = this.escapeHtml(cleanTags);
      const duration = track.duration || '2:00';
      const rawModel = String(track.model || '').toLowerCase();
      let modelPillText = 'v6-mini';
      if (rawModel.includes('3')) modelPillText = 'v3.5';
      else if (rawModel.includes('v4') || rawModel === '4') modelPillText = 'v4';
      else if (rawModel === 'v6' || rawModel.includes('hawk')) modelPillText = 'v6';

      const downloadHref = track.id
        ? `/api/proxy-audio?id=${encodeURIComponent(track.id)}&download=1&title=${encodeURIComponent(track.title || 'AuraSound_Song')}`
        : audioUrl;

      return `
        <div class="suno-creations-card" data-track-id="${track.id}">
          <div class="suno-card-media" onclick="window.sunoStudio.playClip('${track.id}')">
            <img src="${thumb}" alt="${safeTitle}" class="suno-card-img" loading="lazy" onerror="this.src='/icons/icon.svg'">
            <div class="suno-card-overlay">
              <div class="suno-card-play-btn" title="${isEn ? 'Play Song' : 'Putar Lagu'}">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><polygon points="8 5 19 12 8 19 8 5"/></svg>
              </div>
            </div>
            <div class="suno-card-badge-top">
              <span class="suno-model-pill">${modelPillText}</span>
            </div>
            <div class="suno-card-badge-bottom">
              <span class="suno-duration-pill">${duration}</span>
            </div>
          </div>

          <div class="suno-card-body" onclick="window.sunoStudio.playClip('${track.id}')" style="cursor: pointer;">
            <h4 class="suno-card-title" title="${safeTitle}">${safeTitle}</h4>
            <div class="suno-card-tags" title="${this.escapeHtml(rawTags)}">
              ${safeTags}
            </div>
            <div class="suno-card-date">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              <span>${track.created_at || (isEn ? 'Today' : 'Hari ini')}</span>
            </div>
          </div>

          <div class="suno-card-footer">
            <button class="suno-action-play" onclick="window.sunoStudio.playClip('${track.id}')" title="${isEn ? 'Play Now' : 'Putar Sekarang'}">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><polygon points="7 5 19 12 7 19 7 5"/></svg>
              <span>${isEn ? 'Play' : 'Putar'}</span>
            </button>
            <div class="suno-action-group">
              <button class="suno-btn-icon row-download-btn ${window.offlineStorage?.isDownloaded(track.id) ? 'is-downloaded' : (window.offlineStorage?.isDownloading(track.id) ? 'is-downloading' : '')}" data-download-track-id="${this.escapeHtml(track.id)}" onclick="window.app.handleTrackDownloadClick(window.sunoStudio.formatTrackObject('${track.id}'))" title="${window.offlineStorage?.isDownloaded(track.id) ? (isEn ? 'Saved Offline (tap to delete)' : 'Tersimpan Offline (klik untuk hapus)') : (isEn ? 'Download Offline' : 'Download untuk Offline')}">
                ${window.app?.renderDownloadBtnInner ? window.app.renderDownloadBtnInner(track.id) : '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>'}
              </button>
              <button class="suno-btn-icon" onclick="window.app.addToQueue(window.sunoStudio.formatTrackObject('${track.id}'))" title="${isEn ? 'Add to Queue' : 'Tambah ke Antrean'}">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
              <a href="${downloadHref}" download="${safeTitle}.m4a" class="suno-btn-icon" title="${isEn ? 'Save Audio File' : 'Ekspor File Audio'}" target="_blank" rel="noopener">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M5 20h14"/></svg>
              </a>
              <button class="suno-btn-icon btn-delete" onclick="window.sunoStudio.deleteSong('${this.escapeHtml(track.id)}')" title="${isEn ? 'Delete from Library' : 'Hapus dari Koleksi'}">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  renderEmptyCreations(msg = null) {
    const container = document.getElementById('suno-library-list');
    if (!container) return;
    const isEn = (window.app?.userProfile?.lang === 'en');

    if (this.librarySearchQuery) {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; padding: 48px 20px; text-align: center; color: #94a3b8;">
          <h3 style="color: #ffffff; margin-bottom: 6px;">${isEn ? 'No matching songs' : 'Tidak ada lagu yang cocok'}</h3>
          <p style="font-size: 0.85rem; color: #64748b;">${isEn ? `No created songs found for keyword "${this.escapeHtml(this.librarySearchQuery)}".` : `Tidak ditemukan lagu buatan Anda untuk kata kunci "${this.escapeHtml(this.librarySearchQuery)}".`}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div style="grid-column: 1 / -1; padding: 48px 24px; text-align: center; background: rgba(15, 23, 42, 0.4); border: 1px dashed rgba(255, 255, 255, 0.15); border-radius: 14px;">
        <h3 style="color: #ffffff; font-size: 1.15rem; margin-bottom: 8px;">${isEn ? 'No Songs Created Yet' : 'Belum Ada Lagu Buatan Anda'}</h3>
        <p style="color: #94a3b8; font-size: 0.84rem; max-width: 440px; margin: 0 auto 18px; line-height: 1.6;">
          ${msg || (isEn ? 'All songs generated via Suno AI Studio will be saved here and can be played anytime.' : 'Semua lagu yang Anda hasilkan melalui Suno AI Studio akan tersimpan murni di sini dan bisa diputar kapan saja.')}
        </p>
        <button class="btn-generate-ai" onclick="window.sunoStudio.switchSubTab('create')" style="display: inline-flex; width: auto; padding: 10px 24px;">
          ${isEn ? 'Open Studio & Create First Song' : 'Buka Studio & Buat Lagu Pertama'}
        </button>
      </div>
    `;
  }

  renderRecentPreview() {
    const container = document.getElementById('suno-recent-preview-container');
    if (!container) return;
    const isEn = (window.app?.userProfile?.lang === 'en');

    const visibleCreations = (this.creations || []).filter(t => t && !this.isPreviewTrack(t));
    if (visibleCreations.length === 0) {
      container.innerHTML = `
        <div class="suno-recent-empty">
          <h4>${isEn ? 'No Songs Created Yet' : 'Belum Ada Lagu Dibuat'}</h4>
          <p>${isEn ? 'Type a theme, lyrics, or genre in the form on the left then click <strong>Generate Song</strong> to start creating!' : 'Ketik tema, lirik, atau genre di formulir sebelah kiri lalu klik <strong>Generate Lagu</strong> untuk mulai berkreasi!'}</p>
        </div>
      `;
      return;
    }

    const latest = visibleCreations[0];
    const thumb = latest.thumbnail || (latest.id ? `https://cdn2.suno.ai/image_${latest.id}.jpeg` : '/icons/icon.svg');
    const safeTitle = this.escapeHtml(latest.title || (isEn ? 'New Song' : 'Lagu Baru'));
    const safeTags = this.escapeHtml(latest.tags || 'AI Music');
    const duration = latest.duration || '2:00';

    container.innerHTML = `
      <div class="suno-recent-preview-card">
        <div class="suno-recent-thumb-wrapper">
          <img src="${thumb}" alt="${safeTitle}" class="suno-recent-thumb" onerror="this.src='/icons/icon.svg'">
          <button class="suno-recent-play-btn" onclick="window.sunoStudio.playClip('${latest.id}')" title="${isEn ? 'Play Song Now' : 'Putar Lagu Sekarang'}">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><polygon points="8 5 19 12 8 19 8 5"/></svg>
          </button>
        </div>
        <div class="suno-recent-info">
          <div class="suno-recent-title" title="${safeTitle}">${safeTitle}</div>
          <div class="suno-recent-tags">
            <span class="badge-ai" style="font-size: 0.65rem; padding: 2px 6px; margin-right: 4px; background: rgba(16, 185, 129, 0.25); color: #34d399;">${isEn ? 'Suno v6-mini (Latest)' : 'Suno v6-mini (Terbaru)'}</span>
            ${safeTags}
          </div>
          <div class="suno-recent-meta">
            <span>${isEn ? 'Duration: ' : 'Durasi: '}${duration}</span>
            <span>${latest.created_at || (isEn ? 'Today' : 'Hari ini')}</span>
          </div>
        </div>
        <div class="suno-recent-actions">
          <button class="btn-recent-play" onclick="window.sunoStudio.playClip('${latest.id}')">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="6 4 18 12 6 20 6 4"/></svg>
            ${isEn ? 'Play Now' : 'Putar Sekarang'}
          </button>
          <button class="btn-recent-sec" onclick="window.sunoStudio.switchSubTab('library')">
            ${isEn ? 'Open Library' : 'Buka Koleksi'} (${this.totalCreations})
          </button>
        </div>
      </div>
    `;
  }

  formatTrackObject(clipId) {
    let clip = this.creations.find(c => c.id === clipId);
    if (!clip) {
      clip = { id: clipId };
    }

    let targetAudio = clip.audio_url;
    if (!targetAudio || targetAudio.includes('/api/forbidden')) {
      targetAudio = `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${clip.id}.m4a`;
    }

    return {
      id: clip.id,
      title: clip.title || 'Lagu Baru',
      artist: clip.artist || 'Suno AI (Karya Saya)',
      tags: clip.tags || '',
      prompt: clip.prompt || '',
      lyrics: clip.lyrics || '',
      syncedLyrics: clip.syncedLyrics || clip.lyrics_synced || '',
      lyrics_synced: clip.lyrics_synced || clip.syncedLyrics || '',
      thumbnail: clip.thumbnail || (clip.id ? `https://cdn2.suno.ai/image_${clip.id}.jpeg` : '/icons/icon.svg'),
      audio_url: targetAudio,
      duration: clip.duration || '2:00',
      seconds: clip.seconds || 120,
      type: 'suno'
    };
  }

  playClip(clipIdOrTrack, options = {}) {
    const openCinema = Boolean(options && options.openCinema);
    let track = null;
    if (typeof clipIdOrTrack === 'object' && clipIdOrTrack !== null && clipIdOrTrack.id) {
      track = Object.assign({}, this.formatTrackObject(clipIdOrTrack.id), clipIdOrTrack);
      if (!track.audio_url || track.audio_url.includes('/api/forbidden')) {
        track.audio_url = `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${track.id}.m4a`;
      }
    } else {
      track = this.formatTrackObject(clipIdOrTrack);
    }
    if (track && window.app && window.app.playTrack) {
      if (Array.isArray(this.creations) && this.creations.length > 0) {
        const fullQueue = this.creations.map(c => this.formatTrackObject(c.id));
        const idx = fullQueue.findIndex(t => t.id === track.id);
        if (idx !== -1) {
          window.app.queue = fullQueue;
          window.app.queueIndex = idx;
        }
      }
      window.app.playTrack(track);
      if (openCinema) {
        setTimeout(() => {
          if (typeof window.app.openStudioCinema === 'function') {
            window.app.openStudioCinema();
          }
        }, 150);
      }
    }
  }

  getDeletedIdsSet() {
    try {
      const raw = localStorage.getItem('aurasound_deleted_suno_ids');
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.filter(Boolean).map(String) : []);
    } catch (e) {
      return new Set();
    }
  }

  markDeletedId(clipId) {
    if (!clipId) return;
    try {
      const set = this.getDeletedIdsSet();
      set.add(String(clipId));
      localStorage.setItem('aurasound_deleted_suno_ids', JSON.stringify([...set].slice(-1000)));
    } catch (e) {}
  }

  async deleteSong(clipId, title = '') {
    const matched = Array.isArray(this.creations) ? this.creations.find(c => c && c.id === clipId) : null;
    const resolvedTitle = (title || matched?.title || 'Lagu ini').trim();
    if (!confirm(`Hapus lagu "${resolvedTitle}" dari koleksi buatan Anda?`)) return;

    this.markDeletedId(clipId);
    if (Array.isArray(this.creations)) {
      this.creations = this.creations.filter(c => c && c.id !== clipId);
    }
    this.totalCreations = Math.max(0, (this.totalCreations || 1) - 1, this.creations ? this.creations.length : 0);
    const countBadge = document.getElementById('suno-library-count-badge');
    if (countBadge) countBadge.textContent = `${this.totalCreations}`;
    this.renderCreations();
    this.renderRecentPreview();

    try {
      try {
        const stored = localStorage.getItem('aurasound_local_creations');
        if (stored) {
          const list = JSON.parse(stored);
          if (Array.isArray(list)) {
            localStorage.setItem('aurasound_local_creations', JSON.stringify(list.filter(c => c && c.id !== clipId)));
          }
        }
      } catch (le) {}

      const res = await fetch(`/api/suno/creations/${encodeURIComponent(clipId)}`, { 
        method: 'DELETE',
        headers: this.getAuthHeaders()
      });
      const data = await res.json();
      if (data.success) {
        if (window.app && window.app.showToast) {
          window.app.showToast(`Lagu "${resolvedTitle}" berhasil dihapus dari koleksi.`, 'info');
        }
        await this.fetchCreations(this.currentPage, false);
      }
    } catch (e) {
      console.error('Delete error:', e);
    }
  }

  async disconnectAccount() {
    localStorage.removeItem('aurasound_suno_key');
    localStorage.removeItem('aurasound_suno_provider');
    localStorage.removeItem('aurasound_suno_token');
    if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.saveSunoToken === 'function') {
      window.AuraSoundAndroid.saveSunoToken('');
    }
    if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.clearSunoCookies === 'function') {
      window.AuraSoundAndroid.clearSunoCookies();
    }

    const apiKeyInput = document.getElementById('input-suno-api-key');
    if (apiKeyInput) apiKeyInput.value = '';
    const tokenInput = document.getElementById('input-suno-official-token');
    if (tokenInput) tokenInput.value = '';

    try {
      await fetch('/api/suno/disconnect', { method: 'POST' });
    } catch (e) {
      try {
        await fetch('/api/suno/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ suno_api_key: '' })
        });
      } catch (err) {}
    }

    if (window.app && window.app.showToast) {
      window.app.showToast('Koneksi Suno telah dihapus/direset ke awal! Silakan coba login ke akun Suno Anda.', 'success');
    }

    document.getElementById('modal-token')?.classList.remove('active');
    await this.checkApiStatus();
  }

  async clearApiKey() {
    return this.disconnectAccount();
  }

  isPromptInstruction(text) {
    if (!text || typeof text !== 'string') return false;
    const t = text.toLowerCase();
    const signals = [
      'vocal arrangement', 'instruments:', 'instrument:', 'begin with', 'gradually introduce',
      'create a magical atmosphere', 'melodic progression', 'no rock', 'no rap',
      'no electronic', 'high-quality', 'must remain', 'soundtrack', 'orchestral choir',
      'female lead vocalist', 'male and female choir', 'french horns', 'woodwinds',
      'percussion', 'timpani', 'cinematic drums', 'tempo', 'bpm', 'acoustic guitar, warm',
      '140 bpm', '125 bpm', 'mastering', 'production', 'symphonic metal', 'duet chorus',
      'folk ensemble', 'section 1', 'section 2', 'vocal structure', 'female solo', 'male solo',
      'lead vocal', 'lead vocalist', 'acoustic guitar and accordion', 'whimsical', 'european folk',
      'folk dance', 'only one female', 'structure:'
    ];
    let matches = 0;
    for (const s of signals) { if (t.includes(s)) matches++; }
    if (matches >= 2) return true;
    if (t.includes('vocal arrangement:') || t.includes('instruments:') || t.includes('vocal arrangement') || t.includes('vocal structure')) return true;
    if (/section \d+/i.test(t) && (t.includes('solo') || t.includes('instruments') || t.includes('ensemble') || t.includes('tempo') || t.includes('vocal'))) return true;

    const hasLyricMarkers = /\[(verse|chorus|intro|bridge|outro|pre-chorus|hook|bait|reff)/i.test(text);
    if (!hasLyricMarkers) {
      if (t.includes('lagu ') || t.includes('tentang ') || t.includes('bertemakan ') || t.includes('gaya musik ') || t.includes('soundtrack') || t.includes('create a ') || t.includes('create an ') || t.includes('buatkan ') || t.includes('buat lagu')) {
        return true;
      }
      if (t.includes('cinematic') && (t.includes('vocals') || t.includes('soundtrack') || t.includes('orchestral') || t.includes('choir'))) {
        return true;
      }
    }
    return false;
  }

  isGenuineCustomLyrics(text) {
    if (!text || typeof text !== 'string') return false;
    const trimmed = text.trim();
    if (trimmed.length < 25) return false;
    if (this.isPromptInstruction(trimmed)) return false;
    const lines = trimmed.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 4) return false;
    return lines.some(l =>
      /^\[(verse|chorus|pre-chorus|post-chorus|bridge|intro|outro|hook|refrain|bait|reff|pra-reff|interlude|solo|coda)(\s*\d+|\s*[:\-].*)?\]$/i.test(l)
    );
  }

  isPreviewTrack(c) {
    if (!c) return true;
    const m = c.metadata || c.meta || {};
    const clipType = String(m.type || c.clipType || '').toLowerCase();
    const rawType = String(c.type || '').toLowerCase();
    const status = String(c.status || '').toLowerCase();
    const isInProgress = status === 'submitted' || status === 'queued' || status === 'streaming' || status === 'running' || status === 'generating';

    if (clipType === 'preview' || clipType === 'sample' || clipType === 'upsell') return true;
    if (rawType === 'preview' || rawType === 'sample' || rawType === 'upsell') return true;
    if (c.isPreview === true) return true;

    // Never reject still-generating/streaming clips based on partial duration or provisional can_remix flags
    if (isInProgress) return false;

    if (c.canRemix === false) return true;
    if (m.can_remix === false && clipType !== 'gen' && !m.is_remix) return true;
    const rawDur = Number(m.duration != null ? m.duration : (typeof c.duration === 'number' ? c.duration : NaN));
    if (Number.isFinite(rawDur) && rawDur > 0 && rawDur <= 65 && clipType !== 'gen') return true;
    if (Number.isFinite(rawDur) && rawDur >= 58 && rawDur <= 62) return true;
    const sec = Number(c.seconds);
    if (Number.isFinite(sec) && sec >= 58 && sec <= 62) return true;
    const durStr = typeof c.duration === 'string' ? c.duration.trim() : '';
    if (durStr === '1:00' || durStr === '0:59' || durStr === '1:01') return true;
    return false;
  }

  saveLocalCreationsBackup(newClips) {
    try {
      const deletedIds = this.getDeletedIdsSet();
      const stored = localStorage.getItem('aurasound_local_creations');
      let list = stored ? JSON.parse(stored) : [];
      list = Array.isArray(list) ? list.filter(c => c && !deletedIds.has(String(c.id)) && !this.isPreviewTrack(c)) : [];
      const set = new Set(list.map(c => c.id));
      for (const nc of (newClips || [])) {
        if (!nc || !nc.id || deletedIds.has(String(nc.id)) || this.isPreviewTrack(nc)) continue;
        if (!set.has(nc.id)) {
          list.unshift(nc);
          set.add(nc.id);
        } else {
          const idx = list.findIndex(c => c.id === nc.id);
          if (idx !== -1) list[idx] = Object.assign({}, list[idx], nc);
        }
      }
      localStorage.setItem('aurasound_local_creations', JSON.stringify(list.slice(0, 100)));
    } catch (e) {}
  }

  formatRawAndroidClips(rawClips) {
    if (!Array.isArray(rawClips)) return [];
    const reqTitle = (this._lastRequestedTitle || '').trim();
    const reqTags = (this._lastRequestedTags || '').trim();
    const reqPrompt = (this._lastRequestedPrompt || '').trim();
    const validRawClips = rawClips.filter(c => c && !this.isPreviewTrack(c));

    return validRawClips.slice(0, 2).map(c => {
      let audioUrl = '';
      if (Array.isArray(c.media_urls) && c.media_urls.length > 0) {
        const validMedia = c.media_urls.find(m => m && m.url && !m.url.includes('/api/forbidden'));
        if (validMedia) audioUrl = validMedia.url;
      }
      if (!audioUrl && c.audio_url && !c.audio_url.includes('/api/forbidden')) {
        audioUrl = c.audio_url;
      }
      if (!audioUrl && c.id) {
        audioUrl = `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${c.id}.m4a`;
      }

      const thumb = c.image_url || c.image_large_url || (c.id ? `https://cdn2.suno.ai/image_${c.id}.jpeg` : '/icons/icon.svg');
      const rawDur = Number(c.metadata?.duration ?? c.duration);
      const hasRealDur = Number.isFinite(rawDur) && rawDur > 0;
      const durationSec = hasRealDur ? Math.round(rawDur) : 120;
      const durationStr = hasRealDur
        ? `${Math.floor(durationSec / 60)}:${Math.floor(durationSec % 60).toString().padStart(2, '0')}`
        : 'Sedang dibuat...';
      const genuineLyrics = (c.metadata?.prompt || '').trim();

      return {
        id: c.id,
        title: (c.title && c.title.trim()) || reqTitle || 'Membuat Judul & Lirik...',
        artist: 'Suno v6-mini (Akun Resmi)',
        tags: (c.metadata?.tags && c.metadata.tags.trim()) || c.tags || reqTags || 'Suno AI',
        prompt: c.metadata?.gpt_description_prompt || reqPrompt || '',
        lyrics: genuineLyrics,
        model: 'v6-mini',
        status: c.status || 'submitted',
        thumbnail: thumb,
        audio_url: audioUrl,
        duration: durationStr,
        seconds: durationSec,
        clipType: String((c.metadata || c.meta || {}).type || '').toLowerCase() || undefined,
        type: 'suno',
        created_at: 'Hari ini'
      };
    });
  }

  onAndroidClipStatus(clipsJson, freshToken) {
    try {
      if (freshToken && freshToken.length > 20) {
        localStorage.setItem('aurasound_suno_key', freshToken);
        localStorage.setItem('aurasound_suno_provider', 'suno_official');
      }
      const rawClips = typeof clipsJson === 'string' ? JSON.parse(clipsJson) : clipsJson;
      const formatted = this.formatRawAndroidClips(Array.isArray(rawClips) ? rawClips : []);
      if (this._androidStatusResolve) {
        this._androidStatusResolve(formatted);
        this._androidStatusResolve = null;
      }
    } catch (e) {
      if (this._androidStatusResolve) {
        this._androidStatusResolve([]);
        this._androidStatusResolve = null;
      }
    }
  }

  async fetchClipStatusSmart(clipIds) {
    const isAndroidOfficial = Boolean(
      window.AuraSoundAndroid &&
      typeof window.AuraSoundAndroid.fetchSunoClipsStatus === 'function' &&
      this.getActiveProvider() === 'suno_official'
    );

    if (isAndroidOfficial) {
      try {
        const androidClips = await new Promise((resolve) => {
          const timer = setTimeout(() => {
            if (this._androidStatusResolve === done) {
              this._androidStatusResolve = null;
              resolve([]);
            }
          }, 3000);
          const done = (clips) => {
            clearTimeout(timer);
            resolve(Array.isArray(clips) ? clips : []);
          };
          this._androidStatusResolve = done;
          window.AuraSoundAndroid.fetchSunoClipsStatus(clipIds.join(','));
        });
        if (androidClips.length > 0) {
          return { success: true, clips: androidClips };
        }
      } catch (e) {}
    }

    const res = await fetch(`/api/suno/status?ids=${clipIds.join(',')}`, {
      headers: this.getAuthHeaders()
    });
    return await res.json();
  }

  onAndroidGenerationComplete(clipsJson, freshToken) {
    try {
      if (freshToken && freshToken.length > 20) {
        localStorage.setItem('aurasound_suno_key', freshToken);
        localStorage.setItem('aurasound_suno_provider', 'suno_official');
      }
      const rawClips = typeof clipsJson === 'string' ? JSON.parse(clipsJson) : clipsJson;
      if (!Array.isArray(rawClips) || rawClips.length === 0) {
        throw new Error('Tidak ada klip lagu yang dihasilkan dari Suno.');
      }
      const formattedClips = this.formatRawAndroidClips(rawClips);
      if (formattedClips.length === 0) {
        throw new Error('Klip lagu utuh belum tersedia (hanya preview 1 menit). Silakan coba lagi.');
      }

      this.saveLocalCreationsBackup(formattedClips);
      formattedClips.forEach(track => {
        fetch('/api/suno/creations', {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, this.getAuthHeaders()),
          body: JSON.stringify({ track })
        }).catch(() => {});
      });

      if (!this.creations) this.creations = [];
      [...formattedClips].reverse().forEach(c => {
        const existingIdx = this.creations.findIndex(x => x.id === c.id);
        if (existingIdx !== -1) this.creations[existingIdx] = Object.assign({}, this.creations[existingIdx], c);
        else this.creations.unshift(c);
      });
      this.renderCreations();
      this.renderRecentPreview();

      if (this._androidGenResolve) {
        this._androidGenResolve({ success: true, is_auto: false, data: formattedClips });
        this._androidGenResolve = null;
        this._androidGenReject = null;
      }
    } catch (e) {
      if (this._androidGenReject) {
        this._androidGenReject(e);
        this._androidGenResolve = null;
        this._androidGenReject = null;
      }
    }
  }

  onAndroidGenerationProgress(text) {
    if (!text) return;
    if (this._genTimer1) { clearTimeout(this._genTimer1); this._genTimer1 = null; }
    if (this._genTimer2) { clearTimeout(this._genTimer2); this._genTimer2 = null; }
    const statusText = document.getElementById('suno-status-text');
    if (statusText) statusText.textContent = text;
  }

  onAndroidGenerationError(errorMsg) {
    if (this._androidGenReject) {
      this._androidGenReject(new Error(errorMsg || 'Gagal membuat lagu via Suno.'));
      this._androidGenResolve = null;
      this._androidGenReject = null;
    } else if (window.app && window.app.showToast) {
      window.app.showToast(errorMsg || 'Gagal membuat lagu via Suno.', 'error');
    }
  }

  isJwtFresh(tok) {
    if (!tok || typeof tok !== 'string' || tok.trim().length <= 20) return false;
    const clean = tok.trim();
    if (!clean.startsWith('eyJ')) return true;
    try {
      const parts = clean.split('.');
      if (parts.length >= 2) {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(atob(b64));
        if (payload && payload.exp) {
          return (payload.exp - 5) > (Date.now() / 1000);
        }
      }
    } catch (e) {}
    return false;
  }

  async generateSong({ title, tags, prompt, make_instrumental, model = 'v6-mini' }) {
    if (this.isGenerating) return;
    if (!navigator.onLine) {
      if (window.app && window.app.showToast) {
        window.app.showToast('Mode Offline — sambungkan internet untuk membuat lagu Suno AI.', 'warning');
      }
      return;
    }
    this.isGenerating = true;

    this._lastRequestedTitle = (title || '').trim();
    this._lastRequestedTags = (tags || '').trim();
    this._lastRequestedPrompt = (prompt || '').trim();

    const generateBtn = document.getElementById('suno-generate-btn');
    const statusBox = document.getElementById('suno-status-box');
    const statusText = document.getElementById('suno-status-text');

    if (generateBtn) generateBtn.disabled = true;
    if (statusBox) statusBox.style.display = 'flex';
    if (statusText) statusText.textContent = 'Menyiapkan Suno AI Studio...';

    const activeProvider = this.getActiveProvider();
    const isAndroidClient = Boolean(window.AuraSoundAndroid && typeof window.AuraSoundAndroid.generateSunoSong === 'function');

    if (this._genTimer1) clearTimeout(this._genTimer1);
    if (this._genTimer2) clearTimeout(this._genTimer2);
    this._genTimer1 = null;
    this._genTimer2 = null;

    if (!(isAndroidClient && activeProvider === 'suno_official')) {
      this._genTimer1 = setTimeout(() => {
        if (statusText) statusText.textContent = 'Mengaransemen progresi musik dengan Suno v6-mini...';
      }, 1200);

      this._genTimer2 = setTimeout(() => {
        if (statusText) statusText.textContent = 'Sintesis audio AI & mastering Suno v6-mini...';
      }, 2400);
    }

    try {
      let result = null;

      if (isAndroidClient && activeProvider === 'suno_official') {
        const genStartedAtMs = Date.now();
        const pTrimmed = (prompt || '').trim();
        const isCustomLyrics = !make_instrumental && this.isGenuineCustomLyrics(pTrimmed);

        const androidPayload = {
          title: (title || '').trim(),
          tags: (tags || '').trim(),
          prompt: pTrimmed,
          lyrics: isCustomLyrics ? pTrimmed : '',
          make_instrumental: Boolean(make_instrumental),
          model: model || 'v6-mini',
          isCustomLyrics: Boolean(isCustomLyrics),
          fastPathAttempted: false,
          genStartedAtMs
        };
        result = await new Promise((resolve, reject) => {
          this._androidGenResolve = resolve;
          this._androidGenReject = reject;
          window.AuraSoundAndroid.generateSunoSong(JSON.stringify(androidPayload));
        });
      } else {
        const response = await fetch('/api/suno/generate', {
          method: 'POST',
          headers: this.getAuthHeaders(),
          body: JSON.stringify({
            title,
            tags,
            prompt,
            make_instrumental,
            model: model || 'v6-mini'
          })
        });
        result = await response.json();
      }

      if (this._genTimer1) { clearTimeout(this._genTimer1); this._genTimer1 = null; }
      if (this._genTimer2) { clearTimeout(this._genTimer2); this._genTimer2 = null; }

      if (!result || !result.success) {
        throw new Error(result?.error || 'Gagal membuat lagu via Suno AI.');
      }

      if (statusText) statusText.textContent = 'Menyimpan ke Koleksi Lagu Anda...';

      const clips = result.data || [];
      const clipIds = clips.map(c => c.id).filter(Boolean);

      if (clips.length > 0) {
        this.applyUpdatedClipsToState(clips);
      }

      if (clipIds.length > 0 && !result.is_auto && !result.is_demo) {
        await this.pollClips(clipIds);
      } else {
        await new Promise(r => setTimeout(r, 600));
        const createdTrack = clips[0];
        const songTitle = createdTrack?.title || title || 'Lagu Baru';
        if (window.app && window.app.showToast) {
          window.app.showToast(`Lagu "${songTitle}" berhasil dibuat dan ditambahkan ke Koleksi! 🎵`, 'success');
        }
      }

      await this.fetchCreations(1, false, activeProvider === 'suno_official');
      this.renderRecentPreview();
      await this.checkApiStatus();

      // Play the updated streaming/complete track seamlessly in the mini-player (no forced fullscreen popup)
      const firstId = clips[0]?.id;
      const readyTrack = (firstId && Array.isArray(this.creations) ? this.creations.find(c => c.id === firstId) : null) || clips[0];
      if (readyTrack && readyTrack.id) {
        this.playClip(readyTrack, { openCinema: false });
      }
    } catch (err) {
      if (this._genTimer1) { clearTimeout(this._genTimer1); this._genTimer1 = null; }
      if (this._genTimer2) { clearTimeout(this._genTimer2); this._genTimer2 = null; }
      console.error('Suno generation error:', err);
      if (window.app && window.app.showToast) {
        window.app.showToast(err.message, 'error');
      }
      if (activeProvider === 'suno_official') {
        this.fetchCreations(1, false, true).catch(() => {});
      }
    } finally {
      this.isGenerating = false;
      if (generateBtn) generateBtn.disabled = false;
      if (statusBox) statusBox.style.display = 'none';
    }
  }

  applyUpdatedClipsToState(clips) {
    if (!Array.isArray(clips) || clips.length === 0) return;

    const deletedIds = this.getDeletedIdsSet();
    const previewIds = new Set();
    const validClips = [];
    for (const clip of clips) {
      if (!clip || !clip.id) continue;
      if (deletedIds.has(String(clip.id))) continue;
      if (this.isPreviewTrack(clip)) {
        previewIds.add(clip.id);
      } else {
        validClips.push(clip);
      }
    }

    if (!this.creations) this.creations = [];
    if (previewIds.size > 0) {
      this.creations = this.creations.filter(c => c && !previewIds.has(c.id));
      try {
        const stored = localStorage.getItem('aurasound_local_creations');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            localStorage.setItem('aurasound_local_creations', JSON.stringify(parsed.filter(c => c && !previewIds.has(c.id))));
          }
        }
      } catch (le) {}
    }

    for (const clip of [...validClips].reverse()) {
      const normalizedClip = clip.rawCreatedAt ? clip : Object.assign({ rawCreatedAt: new Date().toISOString() }, clip);
      const idx = this.creations.findIndex(c => c.id === normalizedClip.id);
      if (idx !== -1) {
        this.creations[idx] = Object.assign({}, this.creations[idx], normalizedClip);
      } else {
        this.creations.unshift(normalizedClip);
      }
    }
    this.totalCreations = Math.max(this.totalCreations || 0, this.creations.length);
    const countBadge = document.getElementById('suno-library-count-badge');
    if (countBadge) countBadge.textContent = `${this.totalCreations}`;
    this.saveLocalCreationsBackup(validClips);
    this.renderCreations();
    this.renderRecentPreview();

    if (window.app && window.app.currentTrack) {
      const matchedClip = clips.find(c => c.id === window.app.currentTrack.id);
      if (matchedClip) {
        if (matchedClip.title && matchedClip.title !== 'Membuat Judul & Lirik...') {
          window.app.currentTrack.title = matchedClip.title;
          const playerTitleEl = document.getElementById('player-title');
          if (playerTitleEl) playerTitleEl.textContent = matchedClip.title;
        }
        if (matchedClip.tags) {
          window.app.currentTrack.tags = matchedClip.tags;
        }
        if (matchedClip.thumbnail) {
          window.app.currentTrack.thumbnail = matchedClip.thumbnail;
        }
        if (matchedClip.lyrics && matchedClip.lyrics.trim()) {
          window.app.currentTrack.lyrics = matchedClip.lyrics.trim();
        }
        if (matchedClip.duration) {
          window.app.currentTrack.duration = matchedClip.duration;
        }
        if (matchedClip.seconds) {
          window.app.currentTrack.seconds = matchedClip.seconds;
        }
        if (matchedClip.audio_url && window.app.currentTrack.audio_url !== matchedClip.audio_url) {
          window.app.currentTrack.audio_url = matchedClip.audio_url;
        }
        if (typeof window.app.renderCinemaLyrics === 'function') {
          window.app.renderCinemaLyrics(window.app.currentTrack, window.app.currentTrack.seconds, true);
        }
      }
    }
  }

  finalizeClipsInBackground(clipIds) {
    let checks = 0;
    const maxChecks = 24; // up to 2 min in background until status === 'complete' with true mastered duration
    const bgTimer = setInterval(async () => {
      checks++;
      try {
        const data = await this.fetchClipStatusSmart(clipIds);
        if (data.success && Array.isArray(data.clips) && data.clips.length > 0) {
          this.applyUpdatedClipsToState(data.clips);
          if (data.clips.every(c => c.status === 'complete')) {
            clearInterval(bgTimer);
            if (this.getActiveProvider() === 'suno_official') {
              this.fetchCreations(1, false, true).catch(() => {});
            }
            return;
          }
        }
      } catch (e) {}
      if (checks >= maxChecks) {
        clearInterval(bgTimer);
      }
    }, 5000);
  }

  async pollClips(clipIds) {
    const statusText = document.getElementById('suno-status-text');
    let attempts = 0;
    const intervalMs = 1500;
    const maxAttempts = 60; // up to 90s at 1.5s intervals
    const pollStartMs = Date.now();

    return new Promise((resolve) => {
      let finished = false;
      const tick = async () => {
        if (finished) return;
        attempts++;
        const elapsedSec = Math.max(1, Math.round((Date.now() - pollStartMs) / 1000));
        if (statusText) {
          statusText.textContent = `Rendering audio AI (${elapsedSec}s)...`;
        }

        try {
          const data = await this.fetchClipStatusSmart(clipIds);

          if (data.success && data.clips && data.clips.length > 0) {
            this.applyUpdatedClipsToState(data.clips);

            const activeClips = data.clips.filter(c => c && !this.isPreviewTrack(c));
            const allStreamReady = activeClips.length > 0 && activeClips.every(c => (c.status === 'complete' || c.status === 'streaming') && c.audio_url);
            const anyStreamReady = activeClips.some(c => (c.status === 'complete' || c.status === 'streaming') && c.audio_url);
            const allFullyComplete = activeClips.length > 0 && activeClips.every(c => c.status === 'complete');

            if (allStreamReady || (anyStreamReady && (Date.now() - pollStartMs) >= 10000) || attempts >= maxAttempts) {
              finished = true;
              clearInterval(interval);
              if (!allFullyComplete) {
                this.finalizeClipsInBackground(clipIds);
              }
              if (window.app && window.app.showToast) {
                window.app.showToast('Lagu AI Anda siap diputar dan tersimpan di koleksi! 🎵', 'success');
              }
              resolve();
              return;
            }
          }
        } catch (e) {
          console.warn('Poll error:', e);
        }

        if (attempts >= maxAttempts && !finished) {
          finished = true;
          clearInterval(interval);
          resolve();
        }
      };

      const interval = setInterval(tick, intervalMs);
      tick();
    });
  }

  escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}

window.sunoStudio = new SunoStudio();
