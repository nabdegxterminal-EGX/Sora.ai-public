package dev.soraai.sora

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.Toast
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import java.util.concurrent.Executors

class LoginActivity : AppCompatActivity() {

    private val io = Executors.newSingleThreadExecutor()
    private lateinit var prefs: Prefs
    private lateinit var emailField: EditText
    private lateinit var passwordField: EditText
    private lateinit var errorView: TextView
    private lateinit var submit: TextView
    private lateinit var switchMode: TextView
    private lateinit var progress: ProgressBar
    private var signUpMode = false
    private var busy = false
    private var googleBusy = false

    private val googleClient by lazy {
        GoogleSignIn.getClient(
            this,
            GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(Api.WEB_CLIENT_ID)
                .requestEmail()
                .build()
        )
    }

    companion object {
        private const val RC_GOOGLE = 4211

        /** Set when a screen asks for sign-in in context, so the form opens instead of bouncing back. */
        const val EXTRA_SHOW_FORM = "showSignInForm"
    }

    private var formReady = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        // A fresh install goes straight into the app as a guest. Signing in is offered in context,
        // when something actually needs an account, never as a wall at launch.
        if (prefs.refreshToken.isEmpty() && !intent.getBooleanExtra(EXTRA_SHOW_FORM, false)) {
            startActivity(Intent(this, MainActivity::class.java))
            finish()
            return
        }
        if (prefs.refreshToken.isNotEmpty()) {
            // A stored session goes straight to the chat. Show a plain background while the session is
            // checked, so the sign-in form never flashes in front of a user who is already signed in.
            setContentView(android.widget.FrameLayout(this).apply { setBackgroundColor(getColor(R.color.bg)) })
            restore()
            return
        }
        buildForm()
    }

    private fun buildForm() {
        setContentView(R.layout.activity_login)

        emailField = findViewById(R.id.email)
        passwordField = findViewById(R.id.password)
        errorView = findViewById(R.id.error)
        submit = findViewById(R.id.submit)
        switchMode = findViewById(R.id.switch_mode)
        progress = findViewById(R.id.progress)

        submit.setOnClickListener { doAuth() }
        findViewById<View>(R.id.google).setOnClickListener { startGoogle() }
        findViewById<TextView>(R.id.forgot).setOnClickListener { doReset() }
        switchMode.setOnClickListener {
            signUpMode = !signUpMode
            updateMode()
        }
        findViewById<TextView>(R.id.lang).setOnClickListener { toggleLanguage() }

        if (prefs.email.isNotEmpty()) emailField.setText(prefs.email)
        formReady = true
    }

    private fun doReset() {
        if (busy) return
        val email = emailField.text.toString().trim()
        if (!email.contains("@") || email.length < 5) {
            showError("Enter your email first.")
            return
        }
        setBusy(true)
        errorView.visibility = View.GONE
        io.execute {
            try {
                Api.resetPassword(email)
                runOnUiThread {
                    if (!isFinishing) {
                        setBusy(false)
                        Toast.makeText(this, getString(R.string.reset_sent, email), Toast.LENGTH_LONG).show()
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!isFinishing) {
                        setBusy(false)
                        showError(e.message ?: getString(R.string.error_generic))
                    }
                }
            }
        }
    }

    private fun startGoogle() {
        if (busy) return
        errorView.visibility = View.GONE
        // Google sign-in needs Play Services. Say that plainly instead of failing with a raw code.
        val status = com.google.android.gms.common.GoogleApiAvailability.getInstance()
            .isGooglePlayServicesAvailable(this)
        if (status != com.google.android.gms.common.ConnectionResult.SUCCESS) {
            showError(getString(R.string.google_needs_play))
            return
        }
        setBusy(true)
        googleBusy = true
        try {
            startActivityForResult(googleClient.signInIntent, RC_GOOGLE)
        } catch (e: Exception) {
            googleBusy = false
            setBusy(false)
            showError(e.message ?: getString(R.string.error_generic))
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != RC_GOOGLE) return
        if (resultCode != Activity.RESULT_OK) {
            googleBusy = false
            setBusy(false)
            return
        }
        val account = try {
            GoogleSignIn.getSignedInAccountFromIntent(data).getResult(ApiException::class.java)
        } catch (e: ApiException) {
            googleBusy = false
            setBusy(false)
            showError("Google sign-in failed (code ${e.statusCode}).")
            return
        }
        val idToken = account?.idToken
        if (idToken.isNullOrEmpty()) {
            googleBusy = false
            setBusy(false)
            showError("Google did not return a token. Try again.")
            return
        }
        val email = account.email.orEmpty()
        io.execute {
            try {
                val auth = Api.signInWithGoogle(idToken)
                Api.startSession(auth.idToken)
                prefs.refreshToken = auth.refreshToken
                prefs.email = if (auth.email.isNotEmpty()) auth.email else email
                runOnUiThread { if (!isFinishing) goMain() }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!isFinishing) {
                        googleBusy = false
                        setBusy(false)
                        showError(e.message ?: getString(R.string.error_generic))
                    }
                }
            }
        }
    }

    private fun updateMode() {
        submit.setText(if (signUpMode) R.string.create_account else R.string.sign_in)
        switchMode.setText(if (signUpMode) R.string.switch_to_signin else R.string.switch_to_signup)
        errorView.visibility = View.GONE
    }

    private fun toggleLanguage() {
        val current = AppCompatDelegate.getApplicationLocales().toLanguageTags()
        val next = if (current.startsWith("ar")) "en" else "ar"
        AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(next))
    }

    private fun restore() {
        setBusy(true)
        io.execute {
            try {
                Api.invalidateSession()
                Api.ensureSession(prefs)
                runOnUiThread { if (!isFinishing) goMain() }
            } catch (e: Exception) {
                // Only the server refusing the session ends it. A network failure means the phone
                // cannot reach the server right now: the stored session stays, and the app opens on
                // what is already on the device instead of showing a sign-in form.
                if (e !is Api.ApiException) {
                    runOnUiThread { if (!isFinishing) goMain() }
                    return@execute
                }
                prefs.refreshToken = ""
                runOnUiThread {
                    if (!isFinishing) {
                        if (!formReady) buildForm()
                        setBusy(false)
                    }
                }
            }
        }
    }

    private fun doAuth() {
        if (busy) return
        val email = emailField.text.toString().trim()
        val password = passwordField.text.toString()
        if (!email.contains("@") || email.length < 5) {
            showError("Enter your email.")
            return
        }
        if (password.length < 6) {
            showError("Password must be at least 6 characters.")
            return
        }
        setBusy(true)
        io.execute {
            try {
                val auth = if (signUpMode) Api.signUp(email, password) else Api.signIn(email, password)
                Api.startSession(auth.idToken)
                prefs.refreshToken = auth.refreshToken
                prefs.email = if (auth.email.isNotEmpty()) auth.email else email
                runOnUiThread { if (!isFinishing) goMain() }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!isFinishing) {
                        setBusy(false)
                        showError(e.message ?: getString(R.string.error_generic))
                    }
                }
            }
        }
    }

    private fun showError(message: String) {
        errorView.text = message
        errorView.visibility = View.VISIBLE
    }

    private fun setBusy(value: Boolean) {
        busy = value
        if (!formReady) return
        progress.visibility = if (value) View.VISIBLE else View.GONE
        submit.isEnabled = !value
        submit.alpha = if (value) 0.5f else 1f
        findViewById<View>(R.id.google).isEnabled = !value
        findViewById<View>(R.id.google).alpha = if (value) 0.5f else 1f
    }

    private fun goMain() {
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }
}
