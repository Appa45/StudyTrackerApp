
import * as Keychain from 'react-native-keychain';

const SERVICE = 'studytracker.auth';

// ==========================================
// SAVE SESSION
// ==========================================

export const saveSession = async (
  refreshToken: string,
): Promise<void> => {
  if (
    typeof refreshToken !== 'string' ||
    !refreshToken.trim()
  ) {
    throw new Error('Invalid refresh token.');
  }

  const result = await Keychain.setGenericPassword(
    'studytracker',
    refreshToken,
    {
      service: SERVICE,
    },
  );

  if (!result) {
    throw new Error('Unable to save session.');
  }

  if (__DEV__) {
    console.log('[KEYCHAIN] Session saved');
  }
};

// ==========================================
// GET SAVED SESSION
// ==========================================

export const getSession = async (): Promise<
  string | null
> => {
  const credentials =
    await Keychain.getGenericPassword({
      service: SERVICE,
    });

  if (!credentials) {
    if (__DEV__) {
      console.log('[KEYCHAIN] No saved session');
    }

    return null;
  }

  if (__DEV__) {
    console.log('[KEYCHAIN] Saved session found');
  }

  return credentials.password;
};

// ==========================================
// CLEAR SESSION
// ==========================================

export const clearSession = async (): Promise<void> => {
  await Keychain.resetGenericPassword({
    service: SERVICE,
  });

  const remainingSession = await getSession();

  if (remainingSession !== null) {
    throw new Error('Unable to clear session.');
  }

  if (__DEV__) {
    console.log('[KEYCHAIN] Session cleared');
  }
};
