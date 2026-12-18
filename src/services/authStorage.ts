import * as Keychain from 'react-native-keychain';

const SERVICE = 'studytracker.auth';

export const saveSession = async (
  refreshToken: string,
) => {
  await Keychain.setGenericPassword(
    'studytracker',
    refreshToken,
    {
      service: SERVICE,
    },
  );
};

export const getSession = async () => {
  const credentials =
    await Keychain.getGenericPassword({
      service: SERVICE,
    });

  if (!credentials) {
    return null;
  }

  return credentials.password;
};

export const clearSession = async () => {
  await Keychain.resetGenericPassword({
    service: SERVICE,
  });
};