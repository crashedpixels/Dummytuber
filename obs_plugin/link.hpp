// The connection to DummyTuber on this PC: an HTTP upgrade, then a plain stream both ways (see obs_plugin_main.js).
#pragma once
#include <condition_variable>
#include <cstdint>
#include <mutex>
#include <string>

class Link {
public:
	~Link() { close_socket(); }
	// what: the upgrade name; query: "?width=..." or empty. False: DummyTuber isn't there, or refused.
	bool open(const std::string &what, const std::string &query);
	bool read(void *into, size_t bytes);      // all of it, or false when the connection is gone
	bool read_line(std::string &line);
	bool write(const std::string &text);      // from any thread; never waits
	void close_socket();                      // by the reading thread
	void interrupt();                         // from any thread: makes read() and open() give up
	void stop();                              // interrupt, for good
	bool stopping();
	void pause();                             // before trying again; ends early on stop()

private:
	std::mutex lock;
	std::condition_variable wake;
	int fd = -1;
	bool stopped = false;
	std::string buffered;
};
