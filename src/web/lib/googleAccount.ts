// Apart from the sign-in page, because Google's code is many times larger. Only panels that offer Google sign-in load it.
import { getApp, getApps, initializeApp, type FirebaseOptions } from "@firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup } from "@firebase/auth";

/** Opens Google's own window. Returns the account that was chosen there, with Google's proof that it is theirs. */
export async function chooseGoogleAccount(config: FirebaseOptions) {
  const app = getApps().length === 0 ? initializeApp(config) : getApp();
  const { user } = await signInWithPopup(getAuth(app), new GoogleAuthProvider());
  if (!user.email) throw new Error("No email associated with this Google account");
  return { email: user.email, googleId: user.uid, name: user.displayName || "", photoURL: user.photoURL || "", idToken: await user.getIdToken() };
}
