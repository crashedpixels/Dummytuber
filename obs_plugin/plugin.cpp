// DummyTuber's OBS plugin: the avatar as a source, and the Dummy panel.
#include <obs-module.h>

OBS_DECLARE_MODULE()
MODULE_EXPORT const char *obs_module_name(void) { return "DummyTuber"; }
MODULE_EXPORT const char *obs_module_description(void) { return "The DummyTuber avatar as a source, and a panel with its buttons"; }

void register_avatar_source();
void add_panel();
void drop_panel();

bool obs_module_load(void)
{
	register_avatar_source();
	return true;
}
void obs_module_post_load(void) { add_panel(); }
void obs_module_unload(void) { drop_panel(); }
