cmake_minimum_required(VERSION 3.22)
project(igloohub-srt-receiver VERSION 1.0.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Direct SDK paths (used by CI with official OBS Studio 33 + obs-deps)
set(OBS_INCLUDE_DIR "" CACHE PATH "Path to libobs headers directory")
set(OBS_LIB "" CACHE FILEPATH "Path to obs.lib import library")
set(OBS_DEPS_DIR "" CACHE PATH "Path to extracted obs-deps directory (include/ and lib/)")

add_library(igloohub-srt-receiver MODULE
    src/obs_srt_plugin.cpp
    src/srt_receiver.cpp
)

target_include_directories(igloohub-srt-receiver PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
)

if(OBS_INCLUDE_DIR AND OBS_LIB)
    target_include_directories(igloohub-srt-receiver PRIVATE "${OBS_INCLUDE_DIR}")
    target_link_libraries(igloohub-srt-receiver PRIVATE "${OBS_LIB}")
else()
    find_package(libobs REQUIRED)
    target_link_libraries(igloohub-srt-receiver PRIVATE OBS::libobs)
endif()

if(OBS_DEPS_DIR)
    target_include_directories(igloohub-srt-receiver PRIVATE "${OBS_DEPS_DIR}/include")
    find_library(AVFORMAT_LIB NAMES avformat libavformat PATHS "${OBS_DEPS_DIR}/lib" "${OBS_DEPS_DIR}/bin" REQUIRED NO_DEFAULT_PATH)
    find_library(AVCODEC_LIB NAMES avcodec libavcodec PATHS "${OBS_DEPS_DIR}/lib" "${OBS_DEPS_DIR}/bin" REQUIRED NO_DEFAULT_PATH)
    find_library(AVUTIL_LIB NAMES avutil libavutil PATHS "${OBS_DEPS_DIR}/lib" "${OBS_DEPS_DIR}/bin" REQUIRED NO_DEFAULT_PATH)
    find_library(SWRESAMPLE_LIB NAMES swresample libswresample PATHS "${OBS_DEPS_DIR}/lib" "${OBS_DEPS_DIR}/bin" REQUIRED NO_DEFAULT_PATH)
    target_link_libraries(igloohub-srt-receiver PRIVATE
        "${AVFORMAT_LIB}"
        "${AVCODEC_LIB}"
        "${AVUTIL_LIB}"
        "${SWRESAMPLE_LIB}"
    )
else()
    find_package(FFmpeg REQUIRED COMPONENTS avformat avcodec avutil swresample)
    target_include_directories(igloohub-srt-receiver PRIVATE ${FFMPEG_INCLUDE_DIRS})
    target_link_libraries(igloohub-srt-receiver PRIVATE
        FFmpeg::avformat
        FFmpeg::avcodec
        FFmpeg::avutil
        FFmpeg::swresample
    )
endif()

if(WIN32)
    target_link_libraries(igloohub-srt-receiver PRIVATE d3d11 dxgi ws2_32)
    target_compile_definitions(igloohub-srt-receiver PRIVATE
        NOMINMAX
        WIN32_LEAN_AND_MEAN
        IGLOO_SRT_USE_D3D11VA=1
    )
endif()

set_target_properties(igloohub-srt-receiver PROPERTIES
    PREFIX ""
    CXX_VISIBILITY_PRESET hidden
)
