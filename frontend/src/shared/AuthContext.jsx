import React, { createContext, useContext, useState, useCallback } from 'react';

const AuthContext = createContext(null);

const STORAGE_KEYS = {
  TOKEN: 'resilio_token',
  USER: 'resilio_user',
  ROLE: 'resilio_role',
};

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
  const [isPublicPortal, setIsPublicPortal] = useState(false);

  // Authenticate as OTP-verified Citizen
  const loginAsCitizen = useCallback((accessToken, userData) => {
    setToken(accessToken);
    setUser(userData);
    setRole('CITIZEN');
    setIsPublicPortal(false);

    localStorage.setItem(STORAGE_KEYS.TOKEN, accessToken);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
    localStorage.setItem(STORAGE_KEYS.ROLE, 'CITIZEN');
  }, []);

  // Authenticate as Official (ADMIN only)
  const loginAsOfficial = useCallback((accessToken, userRole, userData) => {
    setToken(accessToken);
    setUser(userData);
    setRole(userRole);
    setIsPublicPortal(false);

    localStorage.setItem(STORAGE_KEYS.TOKEN, accessToken);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
    localStorage.setItem(STORAGE_KEYS.ROLE, userRole);
  }, []);

  // Enter public read-only Citizen Portal without login
  const enterPublicPortal = useCallback(() => {
    setIsPublicPortal(true);
  }, []);

  const exitPublicPortal = useCallback(() => {
    setIsPublicPortal(false);
  }, []);

  // Sign out cleanup
  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setRole(null);
    setIsPublicPortal(false);

    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
    localStorage.removeItem(STORAGE_KEYS.ROLE);
  }, []);

  const value = {
    token,
    user,
    role,
    isAuthenticated: Boolean(token),
    isAdmin: role === 'ADMIN',
    isCitizen: role === 'CITIZEN',
    isPublicPortal,
    enterPublicPortal,
    exitPublicPortal,
    loginAsCitizen,
    loginAsOfficial,
    logout,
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
