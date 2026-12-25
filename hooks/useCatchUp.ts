import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useSocket } from './useSocket';

/**
 * Runs `refresh` whenever live messages may have been missed: when the live
 * connection is made again, and when the app comes back on screen. Live events
 * sent while the phone was disconnected are never sent again.
 */
export function useCatchUp(refresh: () => void) {
  const socket = useSocket();

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  useEffect(() => {
    if (!socket) return;
    socket.on('connect', refresh);
    return () => { socket.off('connect', refresh); };
  }, [socket, refresh]);
}
