import { getBaseUrl } from '@/constants/api'; // Import getBaseUrl from centralized file
import { useRouter } from 'expo-router'; // Import useRouter
import * as SecureStore from 'expo-secure-store'; // For storing JWT securely
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { apiFetch } from '@/utils/apiFetch';

export interface User {
  _id: string;
  username: string;
  email: string;
  profilePicture: string;
  banner?: string;
  friends: string[];
  pushToken?: string;
  blockedUsers?: string[];
  isVerified?: boolean;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (email: string, password: string) => Promise<boolean>;
  register: (username: string, email: string, password: string) => Promise<{ success: boolean; needsVerification?: boolean; email?: string }>;
  verifyEmail: (email: string, code: string) => Promise<boolean>;
  resendVerificationEmail: (email: string) => Promise<{ success: boolean; message?: string }>;
  forgotPassword: (email: string) => Promise<boolean>;
  resetPassword: (email: string, code: string, newPassword: string) => Promise<boolean>;
  googleLogin: (userInfo: any) => Promise<boolean>;
  logout: () => void;
  isLoading: boolean;
  isInitializing: boolean;
  updateUser: (newUser: any) => void;
  fetchUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const BASE_URL = getBaseUrl(); // Use the centralized getBaseUrl()

export function useAuth() {
  const context = useContext(AuthContext);
  // Return a safe empty state if context is missing (during initialization or if provider missing)
  if (!context) {
    return {
      user: null,
      token: null,
      login: async () => false,
      register: async () => ({ success: false }),
      verifyEmail: async () => false,
      resendVerificationEmail: async () => ({ success: false, message: undefined }),
      forgotPassword: async () => false,
      resetPassword: async () => false,
      googleLogin: async () => false,
      logout: () => {},
      isLoading: false,
      isInitializing: false,
      updateUser: () => {},
      fetchUser: async () => {},
    };
  }
  return context;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  // isInitializing only covers the one-time SecureStore check on app start.
  // It is intentionally kept separate from isLoading so that individual
  // actions (login/logout/etc.) never cause the whole app's navigator to
  // unmount, which was crashing the app on logout in production builds.
  const [isInitializing, setIsInitializing] = useState(true);
  const router = useRouter(); // Initialize router

  useEffect(() => {
    const loadStoredAuth = async () => {
      try {
        const storedToken = await SecureStore.getItemAsync('userToken');
        if (storedToken) {
          setToken(storedToken);
        }
      } catch (error) {
        console.error('Failed to load auth from SecureStore', error);
      } finally {
        setIsInitializing(false);
      }
    };
    loadStoredAuth();
  }, []);

  const login = async (email: string, password: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      const response = await apiFetch(`${BASE_URL}/users/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (response.ok) {
        setToken(data.token);
        setUser({
          _id: data._id,
          username: data.username,
          email: data.email,
          profilePicture: data.profilePicture,
          banner: data.banner,
          friends: data.friends,
          pushToken: data.pushToken
        });
        await SecureStore.setItemAsync('userToken', data.token);
        // Use replace immediately without timeout for better UX, or a shorter one
        router.replace('/(tabs)');
        return true;
      } else {
        if (response.status === 401 && data.message && typeof data.message === 'string' && data.message.includes('verify')) {
          router.push({ pathname: '/verify-email', params: { email } });
        }
        console.error('Login failed:', data.message || data.error || data);
        return false;
      }
    } catch (error) {
      console.error('Network error during login:', error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (username: string, email: string, password: string): Promise<{ success: boolean; needsVerification?: boolean; email?: string }> => {
    try {
      setIsLoading(true);
      const response = await apiFetch(`${BASE_URL}/users/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username, email, password }),
      });

      const data = await response.json();

      if (response.status === 201) {
        return { success: true, needsVerification: true, email };
      } else {
        console.error('Registration failed:', data.message || data.error || data);
        return { success: false };
      }
    } catch (error) {
      console.error('Network error during registration:', error);
      return { success: false };
    } finally {
      setIsLoading(false);
    }
  };

  const verifyEmail = async (email: string, code: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      const response = await apiFetch(`${BASE_URL}/users/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code }),
      });

      const data = await response.json();

      if (response.ok) {
        setToken(data.token);
        setUser(data);
        await SecureStore.setItemAsync('userToken', data.token);
        router.replace('/(tabs)');
        return true;
      } else {
        return false;
      }
    } catch (error) {
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const resendVerificationEmail = async (email: string): Promise<{ success: boolean; message?: string }> => {
    try {
      setIsLoading(true);
      const response = await apiFetch(`${BASE_URL}/users/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (response.ok) {
        return { success: true, message: data.message };
      } else {
        return { success: false, message: data.message || 'Failed to resend code' };
      }
    } catch (error) {
      return { success: false, message: 'Network error' };
    } finally {
      setIsLoading(false);
    }
  };

  const forgotPassword = async (email: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      const response = await apiFetch(`${BASE_URL}/users/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      // The backend always responds with the same generic message whether
      // or not the email exists, so a successful request here just means
      // "the request went through" — not that an account was found.
      return response.ok;
    } catch (error) {
      console.error('Network error requesting password reset:', error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const resetPassword = async (email: string, code: string, newPassword: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      const response = await apiFetch(`${BASE_URL}/users/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code, newPassword }),
      });

      const data = await response.json();

      if (response.ok) {
        // Log the user straight in, same as verifyEmail does.
        setToken(data.token);
        setUser(data);
        await SecureStore.setItemAsync('userToken', data.token);
        router.replace('/(tabs)');
        return true;
      }
      return false;
    } catch (error) {
      console.error('Network error resetting password:', error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const googleLogin = async (userInfo: any): Promise<boolean> => {
    try {
      setIsLoading(true);
      const response = await apiFetch(`${BASE_URL}/users/google-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userInfo),
      });

      const data = await response.json();

      if (response.ok) {
        setToken(data.token);
        setUser(data);
        await SecureStore.setItemAsync('userToken', data.token);
        router.replace('/(tabs)');
        return true;
      } else if (data.needsVerification) {
        // Redirect to verify email screen if backend requires it
        router.push({ pathname: '/verify-email', params: { email: data.email } });
        return false;
      }
      return false;
    } catch (error) {
      console.error('Network error during Google login:', error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    // Stop push notifications for this account on this device. Best effort:
    // a network failure must never block logging out.
    if (token) {
      apiFetch(`${BASE_URL}/users/push-token`, {
        repeatable: false, // a late retry could undo the next login's token
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ pushToken: '' }),
      }).catch(() => {});
    }
    try {
      // Clear the stored token first, then clear in-memory state.
      // Navigation to the login screen is handled centrally by the root
      // layout's redirect effect (triggered by token becoming null), so we
      // don't call router.replace() here too — doing so from inside this
      // function used to race with that effect (and with isLoading briefly
      // unmounting the whole navigator), which is what caused the app to
      // crash on logout in production builds.
      await SecureStore.deleteItemAsync('userToken');
    } catch (error) {
      console.error('Failed to clear auth from SecureStore', error);
    } finally {
      setToken(null);
      setUser(null);
    }
  };

  const updateUser = (newUser: any) => {
    setUser(newUser);
  };

  const fetchUser = async () => {
    if (token) {
      try {
        const response = await apiFetch(`${BASE_URL}/users/profile`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (response.ok) {
          const data = await response.json();
          // Profile endpoint returns the raw user object usually, 
          // let's ensure it matches our structure.
          setUser(data);
        } else if (response.status === 401) {
          // Token might be invalid, so log out
          logout();
        }
      } catch (error) {
        console.error('Failed to fetch user profile:', error);
      }
    }
  };

  useEffect(() => {
    if (token) {
      fetchUser();
    }
  }, [token]);

  return (
    <AuthContext.Provider value={{ user, token, login, register, googleLogin, verifyEmail, resendVerificationEmail, forgotPassword, resetPassword, logout, isLoading, isInitializing, updateUser, fetchUser }}>
      {children}
    </AuthContext.Provider>
  );
}
