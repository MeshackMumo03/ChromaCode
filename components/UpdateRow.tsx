import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Colors } from '@/constants/theme';
import { APP_VERSION } from '@/constants/version';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useToast } from '@/hooks/useToast';

/**
 * Settings row that finds, downloads and installs over-the-air updates. The app
 * also checks by itself each time it opens; this is for not having to wait.
 */
export function UpdateRow() {
  const colors = Colors[useColorScheme() ?? 'light'];
  const { showToast } = useToast();
  const { isUpdatePending, isDownloading } = Updates.useUpdates();
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState('');
  const busy = checking || isDownloading;

  const check = async () => {
    if (!Updates.isEnabled) {
      showToast('Updates work in the installed app only.', 'info');
      return;
    }
    setChecking(true);
    setNote('');
    try {
      const found = await Updates.checkForUpdateAsync();
      if (found.isAvailable) await Updates.fetchUpdateAsync();
      else setNote('You have the latest version.');
    } catch {
      showToast('Could not check for updates. Please try again.', 'error');
    } finally {
      setChecking(false);
    }
  };

  const restart = () => {
    Updates.reloadAsync().catch(() => showToast('Could not restart. Close and reopen the app instead.', 'error'));
  };

  const status = busy ? 'Checking for updates...'
    : isUpdatePending ? 'A new version is ready.'
    : note || `Version ${APP_VERSION}`;

  return (
    <TouchableOpacity
      style={[styles.row, { borderBottomColor: colors.icon + '20' }]}
      onPress={isUpdatePending ? restart : check}
      disabled={busy}
      accessibilityRole="button"
    >
      <Ionicons
        name={isUpdatePending ? 'refresh-outline' : 'cloud-download-outline'}
        size={22}
        color={colors.tint}
        style={styles.icon}
      />
      <View style={styles.text}>
        <ThemedText style={styles.label}>{isUpdatePending ? 'Restart to update' : 'Check for updates'}</ThemedText>
        <ThemedText style={[styles.status, { color: colors.icon }]}>{status}</ThemedText>
      </View>
      {busy
        ? <ActivityIndicator size="small" color={colors.tint} />
        : <Ionicons name="chevron-forward" size={20} color={colors.icon} />}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  icon: {
    width: 30,
    marginRight: 10,
  },
  text: {
    flex: 1,
  },
  label: {
    fontSize: 16,
  },
  status: {
    fontSize: 12,
    lineHeight: 16,
  },
});
