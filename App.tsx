
import React, {useEffect, useRef, useState} from 'react';

import {
  StyleSheet,
  ActivityIndicator,
  View,
  StatusBar,
  BackHandler,
  Text,
  TouchableOpacity,
} from 'react-native';

import {WebView} from 'react-native-webview';

import {
  saveSession,
  getSession,
  clearSession,
} from './src/services/authStorage';

import {
  SafeAreaProvider,
  SafeAreaView,
} from 'react-native-safe-area-context';

const WEBSITE_URL =
  'https://studytrack-frontend-phi.vercel.app';

const API_URL =
  'https://study-tracker-be-alpha.vercel.app/api';

type WebSource = {
  uri: string;
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
};

export default function App() {
  const webViewRef =
    useRef<React.ComponentRef<typeof WebView>>(null);

  const [canGoBack, setCanGoBack] = useState(false);

  const [initializing, setInitializing] = useState(true);

  const [error, setError] = useState('');

  const [source, setSource] = useState<WebSource>({
    uri: `${WEBSITE_URL}/login`,
  });

  // Restore saved native authentication session
  const initializeSession = async () => {
    setInitializing(true);
    setError('');

    try {
      const refreshToken = await getSession();

      // First-time user or logged-out user
      if (!refreshToken) {
        setSource({
          uri: `${WEBSITE_URL}/login`,
        });

        return;
      }

      // Validate and restore the existing session
      const response = await fetch(
        `${API_URL}/auth/mobile/session`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            refreshToken,
          }),
        },
      );

      // Session expired or revoked
      if (response.status === 401) {
        await clearSession();

        setSource({
          uri: `${WEBSITE_URL}/login`,
        });

        return;
      }

      if (!response.ok) {
        throw new Error('Unable to restore session.');
      }

      const result = await response.json();

      const {
        refreshToken: newRefreshToken,
        sessionCode,
      } = result.data;

      if (!sessionCode) {
        throw new Error('Invalid session response.');
      }

      // Save rotated refresh token
      if (newRefreshToken) {
        await saveSession(newRefreshToken);
      }

      // Restore the HTTP-only WebView cookie
      setSource({
        uri: `${API_URL}/auth/mobile/consume`,
        method: 'POST',
        body:
          'code=' + encodeURIComponent(sessionCode),
      });
    } catch (err) {
      console.log('Session restoration error:', err);

      // Do not delete saved credentials
      // because of temporary network errors
      setError(
        'Unable to connect. Please check your internet connection.',
      );
    } finally {
      setInitializing(false);
    }
  };

  // Check saved session whenever the app starts
  useEffect(() => {
    void initializeSession();
  }, []);

  // Handle messages from trusted Next.js website
  const handleMessage = async (
    event: {
      nativeEvent: {
        data: string;
        url: string;
      };
    },
  ) => {
    try {
      const messageUrl = new URL(
        event.nativeEvent.url,
      );

      if (messageUrl.origin !== WEBSITE_URL) {
        return;
      }

      const message = JSON.parse(
        event.nativeEvent.data,
      );

      // Website sends a one-time authorization code
      if (message.type === 'LOGIN_SUCCESS') {
        if (
          typeof message.code !== 'string' ||
          !message.code
        ) {
          return;
        }

        const response = await fetch(
          `${API_URL}/auth/mobile/exchange`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              code: message.code,
            }),
          },
        );

        if (!response.ok) {
          throw new Error(
            'Unable to save native session.',
          );
        }

        const result = await response.json();

        const refreshToken =
          result.data?.refreshToken;

        if (!refreshToken) {
          throw new Error(
            'Refresh token not received.',
          );
        }

        await saveSession(refreshToken);

        if (__DEV__) {
          console.log('Native session saved');
        }
      }

      // Website sends this after successful logout
      if (message.type === 'LOGOUT') {
        await clearSession();

        setSource({
          uri: `${WEBSITE_URL}/login`,
        });

        if (__DEV__) {
          console.log('Native session cleared');
        }
      }
    } catch (err) {
      console.log('Authentication bridge error:', err);
      setError('Unable to update your saved session.');
    }
  };

  // Android hardware back button
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (canGoBack && webViewRef.current) {
          webViewRef.current.goBack();
          return true;
        }

        return false;
      },
    );

    return () => {
      subscription.remove();
    };
  }, [canGoBack]);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" />

        {initializing ? (
          <View style={styles.center}>
            <ActivityIndicator
              size="large"
              color="#4F46E5"
            />

            <Text style={styles.loadingText}>
              Restoring your session...
            </Text>
          </View>
        ) : error ? (
          <View style={styles.center}>
            <Text style={styles.errorText}>
              {error}
            </Text>

            <TouchableOpacity
              style={styles.button}
              onPress={() => {
                void initializeSession();
              }}>
              <Text style={styles.buttonText}>
                Try Again
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <WebView
            ref={webViewRef}
            source={source}
            style={styles.webview}

            javaScriptEnabled={true}
            domStorageEnabled={true}

            sharedCookiesEnabled={true}
            thirdPartyCookiesEnabled={true}

            cacheEnabled={true}
            incognito={false}

            allowsFullscreenVideo={true}
            allowsInlineMediaPlayback={true}

            onMessage={handleMessage}

            onNavigationStateChange={navigationState => {
              setCanGoBack(
                navigationState.canGoBack,
              );
            }}

            startInLoadingState={true}

            renderLoading={() => (
              <View style={styles.loader}>
                <ActivityIndicator
                  size="large"
                  color="#4F46E5"
                />
              </View>
            )}

            onError={event => {
              console.log(
                'WebView error:',
                event.nativeEvent,
              );
            }}

            onHttpError={event => {
              console.log(
                'HTTP error:',
                event.nativeEvent.statusCode,
              );
            }}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },

  webview: {
    flex: 1,
  },

  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },

  loader: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#ffffff',
  },

  loadingText: {
    marginTop: 16,
    fontSize: 15,
    color: '#64748B',
  },

  errorText: {
    fontSize: 15,
    color: '#DC2626',
    textAlign: 'center',
    marginBottom: 20,
  },

  button: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 10,
  },

  buttonText: {
    color: '#ffffff',
    fontWeight: '600',
  },
});
