# Fixed test surface in the disposable compositor. Only two expected actions.
import gi, os
gi.require_version("Gtk","3.0")
from gi.repository import Gtk,Gdk
w=Gtk.Window()
w.set_title("Link test")
css=Gtk.CssProvider()
css.load_from_data(b"window {background: #364bdb;} window.rejoined {background: #793fc0;} window.hit {background: #00ac90;} window.done {background: #f2a42a;} label {font-size:48px;color:white;}")
Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(),css,Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
label=Gtk.Label(label="Link  /  22")
w.add(label)
hit=False
def press(win,event):
    global hit
    if event.button==1:
        hit=True
        w.get_style_context().add_class("hit")
        label.set_text("Link  /  click")
    return True
def key(win,event):
    if hit and event.keyval==Gdk.KEY_k:
        w.get_style_context().add_class("done")
        label.set_text("Link  /  click + K")
        open(os.path.join(os.environ["XDG_RUNTIME_DIR"],"confirmed"),"x").close()
    return True
w.add_events(Gdk.EventMask.BUTTON_PRESS_MASK|Gdk.EventMask.KEY_PRESS_MASK)
w.connect("button-press-event",press)
w.connect("key-press-event",key)
# Refresh focus when Weston gives a reconnecting RDP client a new seat.
# A different color after reconnection rules out a cached first frame.
def rejoin(display,seat):
    if not os.environ.get("AL_SCREEN_ONLY23"):
        return
    w.get_style_context().add_class("rejoined")
    label.set_text("Link  /  reconnected")
    w.hide()
    w.show_all()
    w.present()
w.get_display().connect("seat-added",rejoin)
w.show_all()
Gtk.main()
