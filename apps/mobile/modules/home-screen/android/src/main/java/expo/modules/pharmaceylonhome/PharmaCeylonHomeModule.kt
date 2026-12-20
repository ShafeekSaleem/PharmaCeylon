package expo.modules.pharmaceylonhome

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Phone plan Phase 4 item 4: the home screen shortcuts and the count-only widget.
 *
 * Nothing here reads from the API or holds a sign-in. The app writes what the widget shows
 * (signed in or not, how many decisions wait, the branch scope and when it was read) and which
 * shortcuts to offer; the widget and the shortcuts only open the app, which asks for the phone
 * lock as usual.
 */
class PharmaCeylonHomeModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  override fun definition() = ModuleDefinition {
    Name("PharmaCeylonHome")

    Function("setWidget") { signedIn: Boolean, decisions: Int, scope: String, updatedAt: Double ->
      WidgetState.save(context, WidgetState(signedIn, decisions, scope, updatedAt.toLong()))
      DecisionsWidgetProvider.refreshAll(context)
    }

    Function("setShortcuts") { ids: List<String> ->
      HomeShortcuts.set(context, ids)
    }
  }
}
