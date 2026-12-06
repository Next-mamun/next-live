
import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { User, Lock, UserCircle, Phone } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { generateBio } from '../services/geminiService';
import { auth, db } from '../lib/firebase';
import { createUserWithEmailAndPassword, signInWithPopup, signInWithRedirect, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { syncProfileToSupabase, isUsernameTaken, ensureUniqueUsername, cacheUserInDexie } from '../lib/profileSync';
import { normalizeAppRoute } from '@/lib/utils';

const detectDefaultCountryCode = (): string => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const lang = (navigator.language || '').toLowerCase();
    if (tz.includes('Dhaka') || lang.startsWith('bn')) return '+880';
    if (tz.includes('Kolkata') || tz.includes('Calcutta') || lang.includes('en-in') || lang.startsWith('hi')) return '+91';
    if (tz.includes('Karachi') || lang.startsWith('ur')) return '+92';
    if (tz.includes('Riyadh')) return '+966';
    if (tz.includes('Dubai')) return '+971';
    if (tz.includes('Kuala_Lumpur')) return '+60';
    if (tz.includes('Singapore')) return '+65';
    if (tz.includes('London') || lang === 'en-gb') return '+44';
    if (tz.startsWith('America/') || lang === 'en-us' || lang === 'en-ca') return '+1';
  } catch {}
  return '+880';
};

const Register: React.FC = () => {
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    username: '',
    password: '',
    countryCode: detectDefaultCountryCode(),
    phoneNumber: ''
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const { currentUser, setCurrentUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const returnUrl = normalizeAppRoute(searchParams.get('returnUrl') || '/');
  const forceSsoReauth = searchParams.get('sso_reauth') === '1';
  const isNextoSsoFlow =
    returnUrl === '/sso' ||
    returnUrl.startsWith('/sso?') ||
    returnUrl.startsWith('/sso/') ||
    returnUrl.startsWith('/oauth/authorize') ||
    returnUrl.startsWith('/auth/authorize') ||
    returnUrl.startsWith('/auth/sso') ||
    returnUrl.startsWith('/authorize');

  React.useEffect(() => {
    if (!currentUser) return;
    if (forceSsoReauth && !auth.currentUser) return;
    navigate(returnUrl, { replace: true });
  }, [currentUser, navigate, returnUrl, forceSsoReauth]);

  const handleGoogleLogin = async () => {
    try {
      setIsGoogleLoading(true);
      setError('');
      const provider = new GoogleAuthProvider();
      
      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
      
      if (isMobile && !isInIframe) {
        await signInWithRedirect(auth, provider);
        return; // Redirect navigates away
      }
      
      const result = await signInWithPopup(auth, provider);
      
      try {
        const userDoc = await getDoc(doc(db, 'profiles', result.user.uid));
        if (!userDoc.exists()) {
          // Create new user profile
          const emailBase = result.user.email?.split('@')[0] || result.user.uid.substring(0, 8);
          const uniqueUsername = await ensureUniqueUsername(emailBase, result.user.uid);
          const bio = await generateBio(uniqueUsername);
          let optionalPhoneHash: string | undefined;
          if (formData.phoneNumber.trim()) {
            try {
              const { normalizePhoneNumber, sha256Hex } = await import('@/services/contactsSyncService');
              const normalized = normalizePhoneNumber(formData.phoneNumber.trim(), formData.countryCode || '+880');
              if (normalized) {
                optionalPhoneHash = await sha256Hex(normalized);
              }
            } catch {}
          }
          const newProfile = {
             username: uniqueUsername,
             display_name: result.user.displayName || uniqueUsername,
             email: result.user.email,
             bio: bio,
             avatar_url: result.user.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueUsername}`,
             ...(optionalPhoneHash ? { phone_hash: optionalPhoneHash, discoverable_by_phone: true } : {}),
             created_at: new Date().toISOString()
          };
          try {
            await setDoc(doc(db, 'profiles', result.user.uid), newProfile);
          } catch (e) {
            console.warn("Could not save profile to Firestore (quota?):", e);
          }
          const fullProfile = { id: result.user.uid, ...newProfile };
          await syncProfileToSupabase(fullProfile);
          await cacheUserInDexie(fullProfile);
          setCurrentUser(fullProfile as any);
        } else {
          const existingProfile = { id: userDoc.id, ...userDoc.data() };
          await syncProfileToSupabase(existingProfile);
          await cacheUserInDexie(existingProfile);
          setCurrentUser(existingProfile as any);
        }
      } catch (dbError) {
        console.warn("Firestore error during Google login (quota exceeded?):", dbError);
        const emailBase = result.user.email?.split('@')[0] || result.user.uid.substring(0, 8);
        const uniqueUsername = await ensureUniqueUsername(emailBase, result.user.uid);
        const fallbackProfile = { 
          id: result.user.uid, 
          username: uniqueUsername, 
          email: result.user.email, 
          display_name: result.user.displayName || uniqueUsername,
          avatar_url: result.user.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueUsername}`,
          created_at: new Date().toISOString()
        };
        await syncProfileToSupabase(fallbackProfile);
        await cacheUserInDexie(fallbackProfile);
        setCurrentUser(fallbackProfile as any);
      }
      
      navigate(returnUrl, { replace: true });
    } catch (error: any) {
      const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
      if (!isInIframe && (error.code === 'auth/popup-blocked' || error.code === 'auth/popup-closed-by-user')) {
        const provider = new GoogleAuthProvider();
        await signInWithRedirect(auth, provider);
      } else if (
        isInIframe &&
        (error.code === 'auth/popup-blocked' || error.code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          window.top?.postMessage(
            { type: 'NEXT_IFRAME_AUTH_HANDOFF', provider: 'google', mode: 'register' },
            window.location.origin
          );
        } catch {}
        setError('Popup was blocked inside this frame. Use the Google Sign In button at the top bar or sign up with the form below.');
      } else if (isInIframe && error.code === 'auth/popup-closed-by-user') {
        setError('Google sign-in popup was closed before completing.');
      } else {
        setError(error.message);
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (!formData.firstName || !formData.username || !formData.password) {
      setError('First name, username and password are required');
      setLoading(false);
      return;
    }

    if (formData.password.length < 6) {
      setError('Password must be at least 6 characters');
      setLoading(false);
      return;
    }

    const usernameLower = formData.username.trim().toLowerCase();
    if (!usernameLower || /\s/.test(usernameLower)) {
      setError('Username cannot be empty or contain spaces');
      setLoading(false);
      return;
    }

    // Check for existing user across BOTH Supabase and Firestore
    const taken = await isUsernameTaken(usernameLower);
    if (taken) {
      setError('Username already taken');
      setLoading(false);
      return;
    }

    let optionalPhoneHash: string | undefined;
    if (formData.phoneNumber.trim()) {
      try {
        const { normalizePhoneNumber, sha256Hex } = await import('@/services/contactsSyncService');
        const normalized = normalizePhoneNumber(formData.phoneNumber.trim(), formData.countryCode || '+880');
        if (!normalized) {
          setError('Please enter a valid phone number or leave it blank.');
          setLoading(false);
          return;
        }
        optionalPhoneHash = await sha256Hex(normalized);
      } catch {
        setError('Could not process phone number. You can leave it blank and sign up.');
        setLoading(false);
        return;
      }
    }

    try {
      const fakeEmail = `${usernameLower}@nextmedia.app`;
      
      const result = await createUserWithEmailAndPassword(auth, fakeEmail, formData.password);

      const bio = await generateBio(usernameLower);
      
      const newProfile = {
          username: usernameLower,
          email: fakeEmail,
          display_name: formData.lastName ? `${formData.firstName.trim()} ${formData.lastName.trim()}` : formData.firstName.trim(),
          bio: bio,
          avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=${usernameLower}`,
          ...(optionalPhoneHash ? { phone_hash: optionalPhoneHash, discoverable_by_phone: true } : {}),
          created_at: new Date().toISOString()
      };
        
      try {
        await setDoc(doc(db, 'profiles', result.user.uid), newProfile);
      } catch (dbError) {
        console.warn("Could not save profile to Firestore (quota?):", dbError);
      }

      const fullProfile = { id: result.user.uid, ...newProfile };
      await syncProfileToSupabase(fullProfile);
      await cacheUserInDexie(fullProfile);
      
      setCurrentUser(fullProfile as any);
      
      try {
        const saved = localStorage.getItem('next_saved_accounts');
        let accounts = saved ? JSON.parse(saved) : [];
        if (!Array.isArray(accounts)) accounts = [];
        accounts = accounts.map(({ password: _p, ...rest }: any) => rest);
        const newAcc = {
          id: result.user.uid,
          username: usernameLower,
          display_name: newProfile.display_name,
          email: fakeEmail,
          avatar_url: newProfile.avatar_url
        };
        const idx = accounts.findIndex((a: any) => a.id === newAcc.id);
        if (idx > -1) {
          accounts[idx] = { ...accounts[idx], ...newAcc };
        } else {
          accounts.push(newAcc);
        }
        localStorage.setItem('next_saved_accounts', JSON.stringify(accounts));
      } catch (e) {
        console.error('Failed to save account to switcher:', e);
      }
      
      navigate(returnUrl, { replace: true });
    } catch (err: any) {
      if (err.code === 'auth/network-request-failed') {
        setError('Network error: Please check your internet connection and disable ad-blockers.');
      } else if (err.code === 'auth/email-already-in-use') {
        setError('This username is already registered. Please log in instead.');
      } else if (err.code === 'auth/weak-password') {
        setError('Password must be at least 6 characters.');
      } else {
        setError(err.message || 'Registration failed');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-[90vh] p-4 bg-gradient-to-br from-gray-900 via-black to-gray-900">
      <div className="bg-white/10 p-6 sm:p-10 rounded-3xl shadow-2xl w-full max-w-[480px] border border-white/10 backdrop-blur-xl">
        {isNextoSsoFlow && (
          <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-[#1877F2]/20 border border-[#1877F2]/35 text-xs sm:text-sm font-semibold text-blue-200 text-center">
            Create a Next account to continue to Nexto AI
          </div>
        )}
        <div className="mb-8 text-center">
          <img src="https://i.postimg.cc/wxwt5tsk/retouch-2026030721254774.png" alt="Next" className="h-16 w-auto mx-auto mb-4 drop-shadow-lg" />
          <h1 className="text-3xl font-black tracking-tight text-white">Create Account</h1>
          <p className="text-gray-400 font-medium mt-2">Join the Next community today.</p>
        </div>
        
        <form onSubmit={handleRegister} className="flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <User size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                placeholder="First name"
                className="w-full p-4 pl-12 bg-white/5 border border-white/10 rounded-xl outline-none focus:border-[#1877F2] focus:bg-white/10 text-white placeholder-gray-500 font-medium transition-all"
                onChange={e => setFormData({...formData, firstName: e.target.value})}
              />
            </div>
            <div className="relative flex-1">
              <input
                placeholder="Last name"
                className="w-full p-4 bg-white/5 border border-white/10 rounded-xl outline-none focus:border-[#1877F2] focus:bg-white/10 text-white placeholder-gray-500 font-medium transition-all"
                onChange={e => setFormData({...formData, lastName: e.target.value})}
              />
            </div>
          </div>
          
          <div className="relative">
            <UserCircle size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              placeholder="Username (unique identifier)"
              className="w-full p-4 pl-12 bg-white/5 border border-white/10 rounded-xl outline-none focus:border-[#1877F2] focus:bg-white/10 text-white placeholder-gray-500 font-medium transition-all"
              onChange={e => setFormData({...formData, username: e.target.value})}
            />
          </div>
          
          <div className="relative">
            <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="password"
              placeholder="New password"
              className="w-full p-4 pl-12 bg-white/5 border border-white/10 rounded-xl outline-none focus:border-[#1877F2] focus:bg-white/10 text-white placeholder-gray-500 font-medium transition-all"
              onChange={e => setFormData({...formData, password: e.target.value})}
            />
          </div>

          <div className="flex gap-2.5">
            <div className="w-24 shrink-0">
              <input
                type="text"
                inputMode="tel"
                aria-label="Country code"
                maxLength={6}
                value={formData.countryCode}
                placeholder="+880"
                onChange={e => {
                  const raw = e.target.value.replace(/[^0-9+]/g, '');
                  const clean = raw ? (raw.startsWith('+') ? `+${raw.slice(1).replace(/\+/g, '')}` : `+${raw.replace(/\+/g, '')}`) : '';
                  setFormData({...formData, countryCode: clean});
                }}
                className="w-full p-4 bg-white/5 border border-white/10 rounded-xl outline-none focus:border-[#1877F2] focus:bg-white/10 text-white placeholder-gray-500 font-bold text-center tabular-nums transition-all"
              />
            </div>
            <div className="relative flex-1 min-w-0">
              <Phone size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="tel"
                value={formData.phoneNumber}
                placeholder="Phone number (optional)"
                onChange={e => setFormData({...formData, phoneNumber: e.target.value})}
                className="w-full p-4 pl-12 bg-white/5 border border-white/10 rounded-xl outline-none focus:border-[#1877F2] focus:bg-white/10 text-white placeholder-gray-500 font-medium transition-all"
              />
            </div>
          </div>

          {error && <p className="text-red-400 text-sm text-center font-bold bg-red-500/10 p-3 rounded-xl border border-red-500/20">{error}</p>}

          <p className="text-xs text-gray-500 text-center px-4 leading-relaxed">
            By clicking Sign Up, you agree to our <span className="text-gray-300 font-bold">Terms</span>, <Link to="/privacy-policy" className="text-gray-300 font-bold hover:underline">Privacy Policy</Link> and <span className="text-gray-300 font-bold">Cookies Policy</span>.
          </p>

          <button 
            type="submit"
            disabled={loading || isGoogleLoading}
            className="bg-[#1877F2] text-white py-4 rounded-xl font-bold text-xl mt-2 hover:bg-blue-600 shadow-lg hover:shadow-blue-500/20 disabled:opacity-50 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
          >
            {loading && <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>}
            {loading ? 'Creating Account...' : 'Sign Up'}
          </button>

          <div className="flex items-center gap-4 my-2">
            <div className="h-px bg-white/10 flex-1" />
            <span className="text-gray-500 text-sm font-medium">OR</span>
            <div className="h-px bg-white/10 flex-1" />
          </div>

          <button 
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading || isGoogleLoading}
            className="w-full bg-white text-gray-900 py-3.5 rounded-xl font-bold flex items-center justify-center gap-3 hover:bg-gray-100 transition-all shadow-sm active:scale-[0.98] disabled:opacity-50"
          >
            {isGoogleLoading ? (
              <div className="w-6 h-6 border-2 border-gray-900 border-t-transparent rounded-full animate-spin"></div>
            ) : (
              <svg className="w-6 h-6" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
            )}
            {isGoogleLoading ? 'Connecting...' : 'Sign up with Google'}
          </button>

          <Link
            to={
              returnUrl && returnUrl !== '/'
                ? `/login?returnUrl=${encodeURIComponent(returnUrl)}${forceSsoReauth ? '&sso_reauth=1' : ''}`
                : '/login'
            }
            className="text-gray-400 text-center mt-4 text-sm hover:text-white font-bold transition-colors"
          >
            Already have an account? Log in
          </Link>

          {isNextoSsoFlow && typeof window !== 'undefined' && window.self !== window.top ? (
            <button
              type="button"
              onClick={() => window.location.replace('https://nexto-done.vercel.app')}
              className="w-full text-center text-sm font-bold text-gray-400 hover:text-white mt-2 py-1 transition-colors flex items-center justify-center gap-1.5"
            >
              <span>Back to Nexto AI</span>
              <span className="text-[#1877F2]">→</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/')}
              className="w-full text-center text-sm font-bold text-gray-400 hover:text-white mt-2 py-1 transition-colors flex items-center justify-center gap-1.5"
            >
              <span>Explore Next as Guest</span>
              <span className="text-[#1877F2]">→</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
};

export default Register;
