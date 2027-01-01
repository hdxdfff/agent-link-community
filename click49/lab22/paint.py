# Fixed test surface in the disposable compositor. Only two expected actions.
import gi, os
gi.require_version("Gtk","3.0")
from gi.repository import Gtk,Gdk,GLib
w=Gtk.Window()
w.set_title("Link test")
css=Gtk.CssProvider()
css.load_from_data(b"window {background: #364bdb;} window.rejoined {background: #793fc0;} window.hit {background: #00ac90;} window.pulse {background: #be307a;} window.done {background: #f2a42a;} label {font-size:48px;color:white;}")
Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(),css,Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
label=Gtk.Label(label="Link  /  22")
w.add(label)
def mark(stage):
    if os.getenv('AL_MOBILE28')=='1':
        open(os.path.join(os.environ["XDG_RUNTIME_DIR"],stage),"a").close()
hit=False
def press(win,event):
    global hit
    if event.button==1:
        hit=True
        mark("clicked")
        w.get_style_context().add_class("hit")
        label.set_text("Link  /  click")
    return True
def key(win,event):
    mark("keyboard")
    if hit and event.keyval==Gdk.KEY_k:
        w.get_style_context().remove_class("pulse")
        w.get_style_context().add_class("done")
        label.set_text("Link  /  click + K")
        open(os.path.join(os.environ["XDG_RUNTIME_DIR"],"confirmed"),"x").close()
    return True
w.add_events(Gdk.EventMask.BUTTON_PRESS_MASK|Gdk.EventMask.KEY_PRESS_MASK)
w.connect("button-press-event",press)
w.connect("key-press-event",key)
# Distinct test windows identify the original and replacement Weston seats.
if os.environ.get("AL_SECOND_WINDOW26")=="1":
    w.get_style_context().add_class("rejoined")
    label.set_text("Link  /  second input seat")
def pulse():
    style=w.get_style_context()
    if style.has_class("done"): return False
    if hit:
        if style.has_class("pulse"): style.remove_class("pulse")
        else: style.add_class("pulse")
    return True
if os.environ.get("AL_HOUR28")=="1": GLib.timeout_add_seconds(15,pulse)
w.show_all()
mark('painted')
if os.environ.get('AL_SECOND_WINDOW26')=='1': mark('second')
Gtk.main()
