import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const AuthContext = createContext(null);

const STORAGE_KEYS = {
  TOKEN: 'resilio_token',
  USER: 'resilio_user',
  ROLE: 'resilio_role',
  SESSION_TOKEN: 'resilio_session_token',
};

// Generate persistent ephemeral session token for guest or browser identity
function getOrCreateSessionToken() {
  let token = localStorage.getItem(STORAGE_KEYS.SESSION_TOKEN);
  if (!token) {
    token = 'sess_' + Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
    localStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, token);
  }
  return token;
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(STORAGE_KEYS.TOKEN));
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.USER);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [role, setRole] = useState(() => localStorage.getItem(STORAGE_KEYS.ROLE));
  const [sessionToken] = useState(getOrCreateSessionToken);
  const [revocationAlert, setRevocationAlert] = useState(null);

  // Authenticate as OTP-verified Citizen
  const loginAsCitizen = useCallback((accessToken, userData) => {
    setToken(accessToken);
    setUser(userData);
    setRole('CITIZEN');
    setRevocationAlert(null);

    localStorage.setItem(STORAGE_KEYS.TOKEN, accessToken);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
    localStorage.setItem(STORAGE_KEYS.ROLE, 'CITIZEN');
  }, []);

  // Authenticate as Official (ADMIN or RESCUE_LEAD)
  const loginAsOfficial = useCallback((accessToken, userRole, userData) => {
    setToken(accessToken);
    setUser(userData);
    setRole(userRole);
    setRevocationAlert(null);

    localStorage.setItem(STORAGE_KEYS.TOKEN, accessToken);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
    localStorage.setItem(STORAGE_KEYS.ROLE, userRole);
  }, []);

  // Zero-login ephemeral Guest SOS session
  const loginAsGuest = useCallback(() => {
    const guestUser = {
      id: null,
      role: 'GUEST_SOS',
      contact: 'Guest User',
      session_token: sessionToken,
    };
    setToken(null);
    setUser(guestUser);
    setRole('GUEST_SOS');
    setRevocationAlert(null);

    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(guestUser));
    localStorage.setItem(STORAGE_KEYS.ROLE, 'GUEST_SOS');
  }, [sessionToken]);

  // Sign out cleanup
  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setRole(null);
    setRevocationAlert(null);

    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
    localStorage.removeItem(STORAGE_KEYS.ROLE);
  }, []);

  // Triggered when an ACCESS_REVOKED event targets this user
  const triggerRevocation = useCallback((reason) => {
    setRevocationAlert(
      reason || 'SECURITY NOTICE: Your administrative or field access has been revoked by an Administrator.'
    );
    logout();
  }, [logout]);

  const value = {
    token,
    user,
    role,
    sessionToken,
    revocationAlert,
    isAuthenticated: Boolean(token || role === 'GUEST_SOS'),
    isGuest: role === 'GUEST_SOS',
    isAdmin: role === 'ADMIN',
    isRescueLead: role === 'RESCUE_LEAD',
    isCitizen: role === 'CITIZEN',
    loginAsCitizen,
    loginAsOfficial,
    loginAsGuest,
    logout,
    triggerRevocation,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
