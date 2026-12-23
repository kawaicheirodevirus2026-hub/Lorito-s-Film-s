import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  EmailAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase/config';
import { ADMIN_EMAIL, FIELD_LIMITS } from '../types/media';

interface AuthActionResult {
  ok: boolean;
  error?: string;
  code?: string;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  authError: string | null;
  loginWithGoogle: () => Promise<void>;
  loginAdminWithPassword: (password: string) => Promise<AuthActionResult>;
  sendAdminPasswordReset: () => Promise<AuthActionResult>;
  setOrUpdateAdminPassword: (newPassword: string) => Promise<AuthActionResult>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapAdminAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Senha incorreta ou ainda não criada. Se for o seu primeiro acesso, clique em "Primeiro acesso? Criar minha senha agora" logo abaixo.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Ative o provedor "E-mail/Senha" no Firebase Authentication para entrar apenas com senha.';
  }
  if (code === 'auth/weak-password') {
    return 'Escolha uma senha mais forte (mínimo de 8 caracteres).';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Por segurança, entre novamente antes de alterar a senha.';
  }
  if (code === 'auth/provider-already-linked') {
    return 'Uma senha já está cadastrada para esta conta.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Sem conexão com a internet. Tente novamente.';
  }
  return 'Não foi possível concluir a autenticação. Tente novamente.';
}

async function syncUserProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const userRef = doc(db, 'users', user.uid);
  const safeName = (user.displayName || 'Usuário').slice(0, 100);
  const safeEmail = (user.email || '').slice(0, 200);
  const safePhoto = (user.photoURL || '').startsWith('https://')
    ? (user.photoURL || '').slice(0, FIELD_LIMITS.url)
    : '';
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      await updateDoc(userRef, {
        displayName: safeName,
        email: safeEmail,
        photoURL: safePhoto,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userRef, {
        uid: user.uid,
        displayName: safeName,
        email: safeEmail,
        photoURL: safePhoto,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Não foi possível sincronizar perfil do usuário:', err);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      void syncUserProfile(nextUser);

      // Admin status matches Firestore security rules: verified email OR /admins/{uid} doc
      let adminStatus = Boolean(
        nextUser.emailVerified && nextUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
      );
      if (!adminStatus && nextUser.emailVerified) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
          adminStatus = adminSnap.exists();
        } catch {
          adminStatus = false;
        }
      }
      setIsAdmin(adminStatus);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  async function loginWithGoogle() {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao entrar com Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Não foi possível concluir o login com Google. Tente novamente.');
      }
    }
  }

  async function loginAdminWithPassword(password: string): Promise<AuthActionResult> {
    setAuthError(null);
    if (!password || password.length < 1) {
      return { ok: false, error: 'Digite a senha de administrador.' };
    }
    try {
      await signInWithEmailAndPassword(auth, ADMIN_EMAIL, password);
      return { ok: true };
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : undefined;
      return { ok: false, error: mapAdminAuthError(err), code };
    }
  }

  async function sendAdminPasswordReset(): Promise<AuthActionResult> {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, ADMIN_EMAIL);
      return { ok: true };
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : undefined;
      return { ok: false, error: mapAdminAuthError(err), code };
    }
  }

  async function setOrUpdateAdminPassword(newPassword: string): Promise<AuthActionResult> {
    if (!auth.currentUser || !auth.currentUser.email) {
      return { ok: false, error: 'Faça login primeiro para definir ou alterar a senha.' };
    }
    if (newPassword.length < 8) {
      return { ok: false, error: 'A senha precisa ter pelo menos 8 caracteres.' };
    }
    try {
      const hasPasswordProvider = auth.currentUser.providerData.some(
        (p) => p.providerId === 'password'
      );
      if (hasPasswordProvider) {
        await updatePassword(auth.currentUser, newPassword);
      } else {
        const cred = EmailAuthProvider.credential(auth.currentUser.email, newPassword);
        await linkWithCredential(auth.currentUser, cred);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mapAdminAuthError(err) };
    }
  }

  async function logout() {
    setAuthError(null);
    await signOut(auth);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        authError,
        loginWithGoogle,
        loginAdminWithPassword,
        sendAdminPasswordReset,
        setOrUpdateAdminPassword,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider.');
  return ctx;
}
