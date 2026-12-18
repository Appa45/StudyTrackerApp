import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
} from 'react';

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

const LOGIN_URL = `${WEBSITE_URL}/login`;
const API_ORIGIN = new URL(API_URL).origin;
const CONSUME_PATH = '/api/auth/mobile/consume';

function isConsumeUrl(value: string) {
  try {
    const url = new URL(value);
    return url.origin === API_ORIGIN && url.pathname === CONSUME_PATH;
  } catch { return false; }
}

type WebSource = {uri: string} | {html: string; baseUrl: string};

type BridgeEvent = {
  nativeEvent: {
    data: string;
    url: string;
  };
};

export default function App() {
  const webViewRef =
    useRef<React.ComponentRef<typeof WebView>>(null);

  const restoringRef = useRef(false);
  const bridgeBusyRef = useRef(false);
  const canGoBackRef = useRef(false);
  const consumingRef = useRef(false);
  const [consuming, setConsuming] = useState(false);
  const [webViewKey, setWebViewKey] = useState(0);

  const failConsume = useCallback((message: string) => {
    consumingRef.current = false;
    setConsuming(false);
    setError(message);
  }, []);

  useEffect(() => {
    if (!consuming) return;
    const timer = setTimeout(() => {
      if (consumingRef.current) {
        failConsume("Session restoration timed out. Please retry.");
      }
    }, 25000);
    return () => clearTimeout(timer);
  }, [consuming, failConsume]);

  const [initializing, setInitializing] =
    useState(true);

  const [error, setError] = useState('');

  const [bridgeError, setBridgeError] =
    useState('');

  const [source, setSource] =
    useState<WebSource>({
      uri: LOGIN_URL,
    });

  // ==========================================
  // RESTORE SAVED MOBILE SESSION
  // ==========================================

  const initializeSession = useCallback(async () => {
    if (restoringRef.current) {
      return;
    }

    restoringRef.current = true;

    setInitializing(true);
    setError('');
    setBridgeError('');
    consumingRef.current = false;
    setConsuming(false);
    canGoBackRef.current = false;
    setWebViewKey(previous => previous + 1);

    try {
      const refreshToken = await getSession();

      console.log(
        '[AUTH] Saved session available:',
        Boolean(refreshToken),
      );

      if (!refreshToken) {
        console.log('[AUTH] No saved session');

        setSource({
          uri: LOGIN_URL,
        });

        return;
      }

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

      console.log(
        '[AUTH] Restore API status:',
        response.status,
      );

      if (response.status === 401) {
        await clearSession();

        setSource({
          uri: LOGIN_URL,
        });

        return;
      }

      if (!response.ok) {
        throw new Error(
          `Session restoration failed (${response.status})`,
        );
      }

      const result = await response.json();

      const newRefreshToken =
        result.data?.refreshToken;

      const sessionCode =
        result.data?.sessionCode;

      if (
        typeof newRefreshToken !== 'string' ||
        !newRefreshToken ||
        typeof sessionCode !== 'string' ||
        !sessionCode
      ) {
        throw new Error(
          'Invalid mobile session response.',
        );
      }

      // Save rotated refresh token
      await saveSession(newRefreshToken);

      console.log(
        '[AUTH] Rotated session saved:',
        Boolean(await getSession()),
      );

      if (!/^[a-f0-9]{64}$/.test(sessionCode)) {
        throw new Error('Invalid session code.');
      }
      consumingRef.current = true;
      setConsuming(true);
      setSource({
        baseUrl: `${WEBSITE_URL}/`,
        html: `<!doctype html><html><body>
          <form id="restore" method="POST"
            action="${API_URL}/auth/mobile/consume"
            enctype="application/x-www-form-urlencoded">
            <input type="hidden" name="code" value="${sessionCode}" />
          </form>
          <script>document.getElementById('restore').submit();</script>
        </body></html>`,
      });

    } catch (err) {
      console.log(
        '[AUTH] Session restoration failed',
      );

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to restore your session.',
      );

    } finally {
      restoringRef.current = false;
      setInitializing(false);
    }
  }, []);

  // ==========================================
  // INITIAL APPLICATION LOAD
  // ==========================================

  useEffect(() => {
    void initializeSession();
  }, [initializeSession]);

  // ==========================================
  // HANDLE NEXT.JS AUTHENTICATION MESSAGES
  // ==========================================

  const handleMessage = useCallback(
    async (event: BridgeEvent) => {
      if (bridgeBusyRef.current || consumingRef.current) {
        return;
      }

      let message;

      try {
        const messageUrl = new URL(
          event.nativeEvent.url,
        );

        if (messageUrl.origin !== WEBSITE_URL) {
          return;
        }

        message = JSON.parse(
          event.nativeEvent.data,
        );

        if (
          message?.type !== 'LOGIN_SUCCESS' &&
          message?.type !== 'LOGOUT'
        ) {
          return;
        }

      } catch {
        return;
      }

      bridgeBusyRef.current = true;
      setBridgeError('');

      try {

        // ======================================
        // LOGIN SUCCESS
        // ======================================

        if (message.type === 'LOGIN_SUCCESS') {
          console.log(
            '[AUTH] LOGIN_SUCCESS received',
          );

          if (
            typeof message.code !== 'string' ||
            !/^[a-f0-9]{64}$/.test(message.code)
          ) {
            throw new Error(
              'Invalid authorization code.',
            );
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

          console.log(
            '[AUTH] Exchange API status:',
            response.status,
          );

          if (!response.ok) {
            throw new Error(
              `Mobile exchange failed (${response.status})`,
            );
          }

          const result = await response.json();

          const refreshToken =
            result.data?.refreshToken;

          if (
            typeof refreshToken !== 'string' ||
            !refreshToken
          ) {
            throw new Error(
              'Refresh token not received.',
            );
          }

          await saveSession(refreshToken);

          const savedToken = await getSession();

          if (savedToken !== refreshToken) {
            throw new Error(
              'Unable to persist native session.',
            );
          }

          console.log(
            '[AUTH] Native session saved successfully',
          );
        }

        // ======================================
        // LOGOUT
        // ======================================

        if (message.type === 'LOGOUT') {
          console.log(
            '[AUTH] Logout requested',
          );

          const refreshToken = await getSession();

          if (refreshToken) {
            const response = await fetch(
              `${API_URL}/auth/mobile/logout`,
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

            if (
              !response.ok &&
              response.status !== 401
            ) {
              throw new Error(
                'Unable to revoke mobile session. Please retry logout.',
              );
            }
          }

          await clearSession();

          setSource({
            uri: LOGIN_URL,
          });

          console.log(
            '[AUTH] Native session cleared',
          );
        }

      } catch (err) {
        console.log(
          '[AUTH] Authentication bridge failed',
        );

        setBridgeError(
          err instanceof Error
            ? err.message
            : 'Unable to update saved session.',
        );

      } finally {
        bridgeBusyRef.current = false;
      }
    },
    [],
  );

  // ==========================================
  // ANDROID HARDWARE BACK BUTTON
  // ==========================================

  useEffect(() => {
    const subscription =
      BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          if (
            !consumingRef.current &&
            canGoBackRef.current &&
            webViewRef.current
          ) {
            webViewRef.current.goBack();

            return true;
          }

          return false;
        },
      );

    return () => {
      subscription.remove();
    };
  }, []);

  // ==========================================
  // APPLICATION UI
  // ==========================================

  return (
    <SafeAreaProvider>

      <StatusBar barStyle="dark-content" />

      <SafeAreaView
        style={styles.container}
        edges={[
          'top',
          'bottom',
          'left',
          'right',
        ]}>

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

          <View style={styles.webContainer}>

            <WebView
              ref={webViewRef}
              key={webViewKey}

              source={source}
              originWhitelist={['*']}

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

              startInLoadingState={false}

              onNavigationStateChange={state => {
                canGoBackRef.current =
                  state.canGoBack;
              }}

              onShouldStartLoadWithRequest={request => {
                try {
                  const origin = new URL(
                    request.url,
                  ).origin;

                  return (
                    (consumingRef.current && request.url === 'about:blank') ||
                    origin === WEBSITE_URL ||
                    origin === new URL(API_URL).origin ||
                    origin === 'https://accounts.google.com'
                  );
                } catch {
                  return false;
                }
              }}

              onLoadEnd={event => {
                const {url: value} = event.nativeEvent;
                try {
                  const url = new URL(value);
                  console.log('[WEBVIEW] Loaded:', url.origin + url.pathname);
                  if (!consumingRef.current) return;
                  if (isConsumeUrl(value)) {
                    failConsume('Session API did not redirect. Check backend mobile/consume logs.');
                  } else if (url.origin === WEBSITE_URL &&
                    (url.pathname === '/login' || url.pathname === '/dashboard' || url.pathname.startsWith('/dashboard/'))) {
                    consumingRef.current = false;
                    setConsuming(false);
                    if (url.pathname === '/login') {
                      setBridgeError('Session restored but website returned to login. Check authentication cookies.');
                    }
                    webViewRef.current?.clearHistory?.();
                    canGoBackRef.current = false;
                  }
                } catch {
                  // Ignore transient about:blank during form submission.
                }
              }}

              onError={event => {
                console.log('[WEBVIEW] Error code:', event.nativeEvent.code);
                if (consumingRef.current) {
                  failConsume('Unable to load restored session. Please retry.');
                }
              }}

              onHttpError={event => {
                const {statusCode, url} = event.nativeEvent;
                console.log('[WEBVIEW] HTTP status:', statusCode, 'consume:', isConsumeUrl(url));
                if (consumingRef.current && isConsumeUrl(url)) {
                  failConsume(`Session consume failed (HTTP ${statusCode}). Please retry.`);
                }
              }}
            />

            {consuming && (
              <View style={styles.restoreOverlay}>
                <ActivityIndicator size="large" color="#4F46E5" />
                <Text style={styles.loadingText}>Restoring your session...</Text>
              </View>
            )}

            {bridgeError ? (
              <View style={styles.errorBanner}>

                <Text style={styles.bannerText}>
                  {bridgeError}
                </Text>

                <TouchableOpacity
                  onPress={() =>
                    setBridgeError('')
                  }>

                  <Text style={styles.dismissText}>
                    Dismiss
                  </Text>

                </TouchableOpacity>

              </View>
            ) : null}

          </View>
        )}

      </SafeAreaView>

    </SafeAreaProvider>
  );
}

// ==========================================
// STYLES
// ==========================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },

  webContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
  },

  webview: {
    flex: 1,
    backgroundColor: '#ffffff',
  },

  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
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

  restoreOverlay: {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
  backgroundColor: '#FFFFFF',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 10,
  padding: 24,
},

  errorBanner: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 12,
    padding: 14,
    backgroundColor: '#FEE2E2',
    borderRadius: 8,
  },

  bannerText: {
    color: '#991B1B',
    fontSize: 13,
  },

  dismissText: {
    color: '#991B1B',
    fontWeight: '600',
    marginTop: 8,
  },
});
