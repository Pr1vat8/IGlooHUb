cmake_minimum_required(VERSION 3.22)
project(igloohub-mobile-pov VERSION 1.0.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(IGLOOHUB_PROTOCOL_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../protocol")

# Option A: Direct SDK paths (used by CI with official OBS Studio 33 + obs-deps)
set(OBS_INCLUDE_DIR "" CACHE PATH "Path to libobs headers directory")
set(OBS_LIB "" CACHE FILEPATH "Path to obs.lib import library")
set(OBS_DEPS_DIR "" CACHE PATH "Path to extracted obs-deps directory (include/ and lib/)")

add_library(igloohub-mobile-pov MODULE
    src/obs_plugin_main.cpp
    src/hw_video_decoder.cpp
    src/transport_receiver.cpp
    src/pov_hub.cpp
)

target_include_directories(igloohub-mobile-pov PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
    "${IGLOOHUB_PROTOCOL_DIR}"
)

if(OBS_INCLUDE_DIR AND OBS_LIB)
    target_include_directories(igloohub-mobile-pov PRIVATE "${OBS_INCLUDE_DIR}")
    target_link_libraries(igloohub-mobile-pov PRIVATE "${OBS_LIB}")
else()
    find_package(libobs REQUIRED)
    target_link_libraries(igloohub-mobile-pov PRIVATE OBS::libobs)
endif()

if(OBS_DEPS_DIR)
    target_include_directories(igloohub-mobile-pov PRIVATE "${OBS_DEPS_DIR}/include")
    find_library(AVCODEC_LIB NAMES avcodec libavcodec PATHS "${OBS_DEPS_DIR}/lib" "${OBS_DEPS_DIR}/bin" REQUIRED NO_DEFAULT_PATH)
    find_library(AVUTIL_LIB NAMES avutil libavutil PATHS "${OBS_DEPS_DIR}/lib" "${OBS_DEPS_DIR}/bin" REQUIRED NO_DEFAULT_PATH)
    find_library(OPUS_LIB NAMES opus libopus PATHS "${OBS_DEPS_DIR}/lib" "${OBS_DEPS_DIR}/bin" NO_DEFAULT_PATH)
    target_link_libraries(igloohub-mobile-pov PRIVATE "${AVCODEC_LIB}" "${AVUTIL_LIB}")
    if(OPUS_LIB)
        target_link_libraries(igloohub-mobile-pov PRIVATE "${OPUS_LIB}")
        target_compile_definitions(igloohub-mobile-pov PRIVATE IGLOOHUB_HAS_OPUS=1)
    endif()
else()
    find_package(FFmpeg REQUIRED COMPONENTS avcodec avutil)
    find_package(Opus QUIET)
    target_include_directories(igloohub-mobile-pov PRIVATE ${FFMPEG_INCLUDE_DIRS})
    target_link_libraries(igloohub-mobile-pov PRIVATE FFmpeg::avcodec FFmpeg::avutil)
    if(TARGET Opus::opus)
        target_link_libraries(igloohub-mobile-pov PRIVATE Opus::opus)
        target_compile_definitions(igloohub-mobile-pov PRIVATE IGLOOHUB_HAS_OPUS=1)
    endif()
endif()

find_package(LibDataChannel QUIET)
if(TARGET LibDataChannel::LibDataChannel)
    target_link_libraries(igloohub-mobile-pov PRIVATE LibDataChannel::LibDataChannel)
    target_compile_definitions(igloohub-mobile-pov PRIVATE IGLOOHUB_HAS_LIBDATACHANNEL=1)
endif()

if(WIN32)
    target_link_libraries(igloohub-mobile-pov PRIVATE d3d11 dxgi ws2_32)
    target_compile_definitions(igloohub-mobile-pov PRIVATE
        NOMINMAX
        WIN32_LEAN_AND_MEAN
        IGLOOHUB_USE_D3D11VA=1
    )
else()
    target_compile_definitions(igloohub-mobile-pov PRIVATE IGLOOHUB_USE_VAAPI=1)
endif()

set_target_properties(igloohub-mobile-pov PROPERTIES
    PREFIX ""
    CXX_VISIBILITY_PRESET hidden
)
