import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { AppState } from 'react-native';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './useAuth';
import { getBaseUrl } from '@/constants/api';

interface SocketContextType {
  socket: Socket | null;
}

const SocketContext = createContext<SocketContextType | undefined>(undefined);

const BASE_URL = getBaseUrl();
const SOCKET_URL = BASE_URL.replace('/api', '');
const RETRY_MS = 5000;

export function useSocket() {
  const context = useContext(SocketContext);
  if (context === undefined) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context.socket;
}

export function SocketProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth();
  // State, not a ref: screens must re-render when the connection is created, or
  // they never start listening for new messages.
  const [socket, setSocket] = useState<Socket | null>(null);
  const userId = user?._id;

  useEffect(() => {
    if (!token || !userId) return;
    const next = io(SOCKET_URL, {
      transports: ['websocket'], // Prefer websocket
      // The server identifies the user from this token (not from 'join').
      auth: { token },
    });
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    // socket.io stops reconnecting by itself when the server turns it away,
    // which also happens while the server is still starting up.
    const retryIfStopped = () => {
      if (next.active) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => next.connect(), RETRY_MS);
    };

    next.on('connect', () => {
      // Lets the server send push notifications while the app is in the
      // background, even if this connection hasn't dropped yet.
      next.emit('app_state', { active: AppState.currentState === 'active' });
    });
    next.on('connect_error', retryIfStopped);
    next.on('disconnect', retryIfStopped);

    const appState = AppState.addEventListener('change', (state) => {
      // Nothing is sent while disconnected: it would arrive late and be wrong by then.
      if (next.connected) next.emit('app_state', { active: state === 'active' });
      else if (state === 'active') next.connect();
    });
    // The connection is an outside resource this effect owns, so it is stored from here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSocket(next);

    return () => {
      clearTimeout(retryTimer);
      appState.remove();
      next.off('connect_error', retryIfStopped);
      next.off('disconnect', retryIfStopped);
      next.disconnect();
      setSocket(null);
    };
  }, [token, userId]);

  return (
    <SocketContext.Provider value={{ socket }}>
      {children}
    </SocketContext.Provider>
  );
}
