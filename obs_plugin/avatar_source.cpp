// "DummyTuber avatar" in OBS's + menu. DummyTuber draws the avatar and sends finished pictures; this shows the newest.
#include "link.hpp"
#include <obs-module.h>
#include <atomic>
#include <thread>
#include <vector>

namespace {

struct Avatar {
	Link link;
	std::thread reader;
	std::atomic<bool> shown{false};

	std::mutex lock;                          // guards everything below
	uint32_t width = 1920, height = 1080, fps = 60; // what to ask for
	bool like_canvas = true, like_obs = true;
	std::vector<uint8_t> picture;
	uint32_t pic_width = 0, pic_height = 0;
	bool fresh = false;

	gs_texture_t *texture = nullptr;          // graphics thread only
	uint32_t tex_width = 0, tex_height = 0;
	bool visible = false;

	void read_pictures()
	{
		std::vector<uint8_t> next;
		while (!link.stopping()) {
			std::string query;
			{
				std::lock_guard<std::mutex> hold(lock);
				query = "?width=" + std::to_string(width) + "&height=" + std::to_string(height) +
					"&fps=" + std::to_string(fps);
			}
			if (link.open("dummytuber-frames", query)) {
				blog(LOG_INFO, "[DummyTuber] avatar connected");
				link.write(shown ? "1" : "0");
				uint32_t head[3];
				while (link.read(head, sizeof(head))) {
					const uint32_t w = head[1], h = head[2];
					if (head[0] != 0x31465444 || !w || !h || w > 8192 || h > 8192)
						break;
					next.resize((size_t)w * h * 4);
					if (!link.read(next.data(), next.size()))
						break;
					std::lock_guard<std::mutex> hold(lock);
					picture.swap(next);
					pic_width = w;
					pic_height = h;
					fresh = true;
				}
				link.close_socket();
				blog(LOG_INFO, "[DummyTuber] avatar disconnected");
				std::lock_guard<std::mutex> hold(lock); // a frozen avatar would look like a live one
				pic_width = pic_height = 0;
				fresh = true;
			}
			link.pause();
		}
	}
	// Takes the size and speed from OBS where the source is set to follow it. True: something changed.
	bool follow_obs()
	{
		obs_video_info v;
		if (!obs_get_video_info(&v))
			return false;
		const uint32_t w = like_canvas ? v.base_width : width, h = like_canvas ? v.base_height : height;
		const uint32_t f = like_obs ? (v.fps_num + v.fps_den / 2) / v.fps_den : fps;
		const bool changed = w != width || h != height || f != fps;
		width = w;
		height = h;
		fps = f;
		return changed;
	}
};

void update(void *data, obs_data_t *settings)
{
	Avatar *a = (Avatar *)data;
	bool changed;
	{
		std::lock_guard<std::mutex> hold(a->lock);
		const uint32_t w = a->width, h = a->height, f = a->fps;
		const long long size = obs_data_get_int(settings, "size"), speed = obs_data_get_int(settings, "speed");
		a->like_canvas = size == 0;
		a->like_obs = speed == 0;
		if (size) {
			a->height = (uint32_t)size;
			a->width = (uint32_t)size * 16 / 9;
		}
		if (speed)
			a->fps = (uint32_t)speed;
		a->follow_obs();
		changed = w != a->width || h != a->height || f != a->fps;
	}
	if (changed)
		a->link.interrupt();              // it connects again with the new size
}

void *create(obs_data_t *settings, obs_source_t *)
{
	Avatar *a = new Avatar;
	update(a, settings);
	a->reader = std::thread([a] { a->read_pictures(); });
	return a;
}

void destroy(void *data)
{
	Avatar *a = (Avatar *)data;
	a->link.stop();
	a->reader.join();
	obs_enter_graphics();
	gs_texture_destroy(a->texture);
	obs_leave_graphics();
	delete a;
}

void set_shown(Avatar *a, bool on)
{
	a->shown = on;
	a->link.write(on ? "1" : "0");            // DummyTuber rests while no scene shows the avatar
}

void tick(void *data, float)
{
	Avatar *a = (Avatar *)data;
	bool changed;
	{
		std::lock_guard<std::mutex> hold(a->lock);
		changed = a->follow_obs();
	}
	if (changed)
		a->link.interrupt();
}

void render(void *data, gs_effect_t *)
{
	Avatar *a = (Avatar *)data;
	uint32_t width, height;
	{
		std::lock_guard<std::mutex> hold(a->lock);
		width = a->width;
		height = a->height;
		if (a->fresh) {
			a->fresh = false;
			a->visible = a->pic_width > 0;
			if (a->visible) {
				if (!a->texture || a->tex_width != a->pic_width || a->tex_height != a->pic_height) {
					gs_texture_destroy(a->texture);
					a->texture = gs_texture_create(a->pic_width, a->pic_height, GS_BGRA, 1, nullptr, GS_DYNAMIC);
					a->tex_width = a->pic_width;
					a->tex_height = a->pic_height;
				}
				if (a->texture)
					gs_texture_set_image(a->texture, a->picture.data(), a->pic_width * 4, false);
			}
		}
	}
	if (!a->visible || !a->texture)
		return;
	// the picture comes with its alpha already multiplied in
	const bool srgb = gs_framebuffer_srgb_enabled();
	gs_enable_framebuffer_srgb(true);
	gs_blend_state_push();
	gs_blend_function(GS_BLEND_ONE, GS_BLEND_INVSRCALPHA);
	gs_effect_t *effect = obs_get_base_effect(OBS_EFFECT_PREMULTIPLIED_ALPHA);
	gs_effect_set_texture_srgb(gs_effect_get_param_by_name(effect, "image"), a->texture);
	while (gs_effect_loop(effect, "Draw"))
		gs_draw_sprite(a->texture, 0, width, height);
	gs_blend_state_pop();
	gs_enable_framebuffer_srgb(srgb);
}

template<uint32_t Avatar::*Side> uint32_t side(void *data)
{
	Avatar *a = (Avatar *)data;
	std::lock_guard<std::mutex> hold(a->lock);
	return a->*Side;
}

obs_properties_t *properties(void *)
{
	obs_properties_t *p = obs_properties_create();
	obs_property_t *size = obs_properties_add_list(p, "size", "Size", OBS_COMBO_TYPE_LIST, OBS_COMBO_FORMAT_INT);
	obs_property_list_add_int(size, "Same as the OBS canvas", 0);
	for (int h : {2160, 1440, 1080, 720})
		obs_property_list_add_int(size, (std::to_string(h * 16 / 9) + " x " + std::to_string(h)).c_str(), h);
	obs_property_t *speed = obs_properties_add_list(p, "speed", "Frames per second", OBS_COMBO_TYPE_LIST, OBS_COMBO_FORMAT_INT);
	obs_property_list_add_int(speed, "Same as OBS", 0);
	obs_property_list_add_int(speed, "60", 60);
	obs_property_list_add_int(speed, "30", 30);
	obs_properties_add_text(p, "note", "Keep DummyTuber open: it does the tracking and draws the avatar. Move and zoom the avatar there.",
				OBS_TEXT_INFO);
	return p;
}

} // namespace

void register_avatar_source()
{
	obs_source_info i{};
	i.id = "dummytuber_avatar";
	i.type = OBS_SOURCE_TYPE_INPUT;
	i.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW | OBS_SOURCE_SRGB | OBS_SOURCE_DO_NOT_DUPLICATE;
	i.icon_type = OBS_ICON_TYPE_CAMERA;
	i.get_name = [](void *) { return "DummyTuber avatar"; };
	i.create = create;
	i.destroy = destroy;
	i.update = update;
	i.show = [](void *d) { set_shown((Avatar *)d, true); };
	i.hide = [](void *d) { set_shown((Avatar *)d, false); };
	i.video_tick = tick;
	i.video_render = render;
	i.get_width = side<&Avatar::width>;
	i.get_height = side<&Avatar::height>;
	i.get_properties = properties;
	obs_register_source(&i);
}
