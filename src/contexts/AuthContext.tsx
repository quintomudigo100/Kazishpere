import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testConnection } from '../lib/firebase.ts';
import { ensurePlatformStateIfAdmin, ensureUserAccount, isBootstrapAdminEmail } from '../lib/ledger.ts';
import type { CreditWallet, UserAccount } from '../lib/types.ts';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  account: UserAccount | null;
  creditWallet: CreditWallet | null;
  unreadNotifications: number;
  isAdmin: boolean;
  isApprovedProvider: boolean;
  signingIn: boolean;
  authError: string;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [creditWallet, setCreditWallet] = useState<CreditWallet | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      setAuthError('');
      if (!u) {
        setAccount(null);
        setCreditWallet(null);
        setUnreadNotifications(0);
        setAuthReady(true);
        return;
      }
      try {
        const res = await ensureUserAccount({
          uid: u.uid,
          email: u.email || '',
          displayName: u.displayName,
          photoURL: u.photoURL,
        });
        setAccount(res.user);
        setCreditWallet(res.creditWallet);
        await ensurePlatformStateIfAdmin(isBootstrapAdminEmail(u.email, u.emailVerified));
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to initialize account.');
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Live listeners gated on authReady + uid + initialized account
  const hasAccount = Boolean(account?.uid && account.uid === firebaseUser?.uid);
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !hasAccount) return;
    const uid = firebaseUser.uid;
    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) setAccount(snap.data() as UserAccount);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
    );
    const unsubCredit = onSnapshot(
      doc(db, 'credit_wallets', uid),
      (snap) => {
        if (snap.exists()) setCreditWallet(snap.data() as CreditWallet);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `credit_wallets/${uid}`),
    );
    const ntfQ = query(
      collection(db, 'notifications'),
      where('userId', '==', uid),
      where('read', '==', false),
      limit(50),
    );
    const unsubNotif = onSnapshot(
      ntfQ,
      (snap) => setUnreadNotifications(snap.size),
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
    );
    return () => {
      unsubUser();
      unsubCredit();
      unsubNotif();
    };
  }, [authReady, firebaseUser?.uid, hasAccount]);

  const isAdmin = Boolean(
    isBootstrapAdminEmail(firebaseUser?.email, firebaseUser?.emailVerified) ||
      account?.roles.includes('ADMIN'),
  );
  const isApprovedProvider = Boolean(
    account?.providerStatus === 'APPROVED' || account?.roles.includes('FUNDING_PROVIDER'),
  );

  const loginWithGoogle = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled.');
    } finally {
      setSigningIn(false);
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        account,
        creditWallet,
        unreadNotifications,
        isAdmin,
        isApprovedProvider,
        signingIn,
        authError,
        loginWithGoogle,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
