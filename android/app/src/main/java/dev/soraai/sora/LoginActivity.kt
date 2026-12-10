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
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        setContentView(R.layout.activity_login)

        emailField = findViewById(R.id.email)
        passwordField = findViewById(R.id.password)
        errorView = findViewById(R.id.error)
        submit = findViewById(R.id.submit)
        switchMode = findViewById(R.id.switch_mode)
        progress = findViewById(R.id.progress)

        submit.setOnClickListener { doAuth() }
        findViewById<TextView>(R.id.google).setOnClickListener { startGoogle() }
        findViewById<TextView>(R.id.forgot).setOnClickListener { doReset() }
        switchMode.setOnClickListener {
            signUpMode = !signUpMode
            updateMode()
        }
        findViewById<TextView>(R.id.lang).setOnClickListener { toggleLanguage() }

        if (prefs.email.isNotEmpty()) emailField.setText(prefs.email)
        if (prefs.refreshToken.isNotEmpty()) restore()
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
        setBusy(true)
        googleBusy = true
        startActivityForResult(googleClient.signInIntent, RC_GOOGLE)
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
                prefs.refreshToken = ""
                runOnUiThread { if (!isFinishing) setBusy(false) }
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
        progress.visibility = if (value) View.VISIBLE else View.GONE
        submit.isEnabled = !value
        submit.alpha = if (value) 0.5f else 1f
        findViewById<TextView>(R.id.google).isEnabled = !value
        findViewById<TextView>(R.id.google).alpha = if (value) 0.5f else 1f
    }

    private fun goMain() {
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }
}
